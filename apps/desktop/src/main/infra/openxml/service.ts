import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import {
  OPENXML_ERROR_CODES,
  OPENXML_PROTOCOL_VERSION,
  type OpenXmlDoneMessage,
  type OpenXmlJobError,
  type OpenXmlOutcome,
  type OpenXmlPing,
  type OpenXmlReadyMessage,
  type OpenXmlResultFile,
} from "@chengtou/contracts";
import { locateHelper, type HelperLocation } from "./helper-binary";

/**
 * 助手会话：一个项目一个进程，一次一个任务（架构 §10.1–10.2）。
 *
 * 职责边界：
 * - 队列：任务串行，前一个没结束不发下一个 `run`（助手对并发任务直接回失败）。
 * - 任务目录：`openxml-jobs/<job>/request.json` 进、`result.json` 出；成功即删，
 *   失败移入 `failures/openxml-<job>/` 留作现场。
 * - 失败分类：环境问题（找不到二进制、起不来、超时、进程提前退出）报
 *   `OPENXML_ENVIRONMENT`，动作本身的失败按助手返回的 kind 透传。
 */

export interface OpenXmlRunOptions {
  timeoutMs?: number;
}

/** 环境类失败：提示用户检查安装与构建，而不是怀疑数据。 */
export class OpenXmlEnvironmentError extends Error {
  readonly code = OPENXML_ERROR_CODES.environment;
  constructor(message: string) {
    super(message);
    this.name = "OpenXmlEnvironmentError";
  }
}

const defaultTimeoutMs = 60_000;

/** 任务编号：时间戳 + 随机后缀，只含协议允许的字符。 */
export function newJobId(now = new Date()): string {
  const stamp = now
    .toISOString()
    .replace(/[-:.TZ]/g, "")
    .slice(0, 14);
  return `${stamp}-${randomBytes(3).toString("hex")}`;
}

interface Pending {
  resolve: (value: void) => void;
  reject: (error: Error) => void;
}

export class OpenXmlService {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ready: Promise<void> | null = null;
  private pending: Pending | null = null;
  private stderr = "";
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(
    readonly folder: string,
    private readonly location: HelperLocation | null = locateHelper(),
  ) {}

  /** 当前环境是否具备助手；不具备时调用方应给出构建说明。 */
  static availability(): HelperLocation | null {
    return locateHelper();
  }

  async ping(options: OpenXmlRunOptions = {}): Promise<OpenXmlPing> {
    const outcome = await this.run<OpenXmlPing>("ping", {}, options);
    if (!outcome.ok) throw new Error(outcome.error.message);
    return outcome.data;
  }

  /** 读 DOCX 块结构；路径是项目相对路径。 */
  async listBlocks(
    path: string,
    options: OpenXmlRunOptions = {},
  ): Promise<
    OpenXmlOutcome<{ path: string; count: number; blocks: unknown[] }>
  > {
    return this.run("list-blocks", { path }, options);
  }

  /**
   * 提交一个任务。失败不分两类返回：调用方按 `ok` 和 `error.kind` 决定提示方式。
   * 环境类失败在 `spawn` 之前抛 `OpenXmlEnvironmentError`，因为这时还没有 job 现场。
   */
  async run<T>(
    action: string,
    payload: Record<string, unknown>,
    options: OpenXmlRunOptions = {},
  ): Promise<OpenXmlOutcome<T>> {
    if (this.closed) throw new OpenXmlEnvironmentError("助手会话已关闭。");
    if (!this.location)
      throw new OpenXmlEnvironmentError(
        "找不到 Open XML 助手。请先运行 node scripts/build-helper.mjs 构建，或用 OPENXML_HELPER_PATH 指定二进制。",
      );
    const task = this.queue.then(() =>
      this.execute<T>(action, payload, options.timeoutMs ?? defaultTimeoutMs),
    );
    // 队列只保证顺序，不让一次失败拖死后续任务。
    this.queue = task.catch(() => undefined);
    return task;
  }

  async close(): Promise<void> {
    this.closed = true;
    const child = this.child;
    this.child = null;
    this.ready = null;
    if (child && !child.killed) child.kill();
  }

  private async execute<T>(
    action: string,
    payload: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<OpenXmlOutcome<T>> {
    const job = newJobId();
    const directory = join(this.folder, "openxml-jobs", job);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, "request.json"),
      JSON.stringify({ action, payload }),
    );

    try {
      const child = await this.ensureStarted();
      const done = this.waitForDone(job, timeoutMs, child);
      child.stdin.write(
        JSON.stringify({ v: OPENXML_PROTOCOL_VERSION, type: "run", job }) +
          "\n",
      );
      await done;
      const result = this.readResult<T>(job);
      if (!result) {
        this.keepFailure(job);
        return {
          ok: false,
          error: {
            kind: "environment",
            code: OPENXML_ERROR_CODES.environment,
            message: `助手没有写出结果文件。${this.stderrTail()}`,
          },
        };
      }
      if (result.ok) {
        rmSync(directory, { recursive: true, force: true });
        return { ok: true, data: result.data as T };
      }
      // 动作失败也留现场：结果文件里有原因，便于对照代码复现。
      this.keepFailure(job);
      return {
        ok: false,
        error: result.error ?? {
          kind: "business",
          code: OPENXML_ERROR_CODES.jobFailed,
          message: "助手返回失败但没有给出原因。",
        },
      };
    } catch (error) {
      this.keepFailure(job);
      const message = (error as Error).message;
      if (error instanceof OpenXmlEnvironmentError) throw error;
      return {
        ok: false,
        error: {
          kind: "environment",
          code: OPENXML_ERROR_CODES.environment,
          message: `${message}${this.stderrTail()}`,
        },
      };
    }
  }

  private async ensureStarted(): Promise<ChildProcessWithoutNullStreams> {
    if (this.child && !this.child.killed && this.ready) {
      await this.ready;
      return this.child;
    }
    if (!this.location) throw new OpenXmlEnvironmentError("找不到助手二进制。");
    const child = spawn(this.location.binary, ["--workspace", this.folder], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    this.stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      this.stderr = (this.stderr + chunk.toString("utf8")).slice(-2000);
    });
    const ready = new Promise<void>((resolve, reject) => {
      const lines = createInterface({ input: child.stdout });
      lines.on("line", (line) => {
        let message: OpenXmlReadyMessage | OpenXmlDoneMessage;
        try {
          message = JSON.parse(line) as
            OpenXmlReadyMessage | OpenXmlDoneMessage;
        } catch {
          return;
        }
        if (message.type === "ready") {
          resolve();
          return;
        }
        if (message.type === "done") {
          this.pending?.resolve();
          this.pending = null;
        }
      });
      child.once("error", (error) => {
        this.child = null;
        this.ready = null;
        reject(
          new OpenXmlEnvironmentError(
            `助手启动失败：${error.message}${this.stderrTail()}`,
          ),
        );
      });
      child.once("exit", (code) => {
        this.child = null;
        this.ready = null;
        const pending = this.pending;
        this.pending = null;
        pending?.reject(
          new OpenXmlEnvironmentError(
            `助手进程已退出（code ${code ?? "null"}）。${this.stderrTail()}`,
          ),
        );
      });
    });
    this.ready = ready;
    await ready;
    return child;
  }

  private waitForDone(
    _job: string,
    timeoutMs: number,
    child: ChildProcessWithoutNullStreams,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null;
        // 超时按环境问题处理：进程可能卡在打开文件或等待用户环境。
        child.kill();
        reject(
          new OpenXmlEnvironmentError(
            `助手任务超过 ${Math.round(timeoutMs / 1000)} 秒未完成，已终止进程。`,
          ),
        );
      }, timeoutMs);
      this.pending = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
    });
  }

  private readResult<T>(job: string): OpenXmlResultFile<T> | null {
    const path = join(this.folder, "openxml-jobs", job, "result.json");
    if (!existsSync(path)) return null;
    try {
      return JSON.parse(readFileSync(path, "utf8")) as OpenXmlResultFile<T>;
    } catch {
      return null;
    }
  }

  /** 失败现场移到 `failures/`，任务目录本身不留，避免下次启动被当成待恢复任务。 */
  private keepFailure(job: string): void {
    const from = join(this.folder, "openxml-jobs", job);
    if (!existsSync(from)) return;
    const to = join(this.folder, "failures", `openxml-${job}`);
    try {
      mkdirSync(join(this.folder, "failures"), { recursive: true });
      rmSync(to, { recursive: true, force: true });
      renameSync(from, to);
    } catch {
      rmSync(from, { recursive: true, force: true });
    }
  }

  private stderrTail(): string {
    const value = this.stderr.trim();
    return value ? ` 助手输出：${value}` : "";
  }
}

/** 环境类失败的统一提示，界面与测试共用一份文案。 */
export function openXmlEnvironmentError(error: OpenXmlJobError): string {
  if (error.code === OPENXML_ERROR_CODES.environment)
    return `Open XML 助手环境异常：${error.message}`;
  return error.message;
}
