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
  type OpenXmlExtractRange,
  type OpenXmlListBlocks,
  type OpenXmlOutcome,
  type OpenXmlPing,
  type OpenXmlReadyMessage,
  type OpenXmlResultFile,
  type OpenXmlWriteText,
} from "@chengtou/contracts";
import { locateHelper, type HelperLocation } from "./helper-binary";

/**
 * 助手会话：一个项目一个进程，一次一个任务。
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
  job: string | null;
  resolve: (value: void) => void;
  reject: (error: Error) => void;
}

export class OpenXmlService {
  private child: ChildProcessWithoutNullStreams | null = null;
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
  ): Promise<OpenXmlOutcome<OpenXmlListBlocks>> {
    return this.run("list-blocks", { path }, options);
  }

  /** 按块序号抽出段落和表格，写成新的 DOCX。 */
  async extractRange(
    path: string,
    start: number,
    end: number,
    output: string,
    options: OpenXmlRunOptions = {},
  ): Promise<OpenXmlOutcome<OpenXmlExtractRange>> {
    return this.run("extract-range", { path, start, end, output }, options);
  }

  /** 把指定段落块写成纯文本，保留段落属性。 */
  async writeText(
    path: string,
    index: number,
    text: string,
    output?: string,
    options: OpenXmlRunOptions = {},
  ): Promise<OpenXmlOutcome<OpenXmlWriteText>> {
    return this.run(
      "write-text",
      output ? { path, index, text, output } : { path, index, text },
      options,
    );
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
    this.stop("助手会话已关闭。");
  }

  private stop(message: string) {
    const child = this.child;
    this.child = null;
    this.pending?.reject(new OpenXmlEnvironmentError(message));
    this.pending = null;
    if (child && child.exitCode === null && !child.killed) child.kill();
  }

  private async execute<T>(
    action: string,
    payload: Record<string, unknown>,
    timeoutMs: number,
  ): Promise<OpenXmlOutcome<T>> {
    if (this.closed) throw new OpenXmlEnvironmentError("助手会话已关闭。");
    const job = newJobId();
    const directory = join(this.folder, "openxml-jobs", job);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, "request.json"),
      JSON.stringify({ action, payload }),
    );

    try {
      const deadline = Date.now() + timeoutMs;
      const child = await this.ensureStarted(timeoutMs);
      if (child !== this.child || this.closed)
        throw new OpenXmlEnvironmentError("助手会话已关闭。");
      const done = this.waitForMessage(job, Math.max(1, deadline - Date.now()));
      child.stdin.write(
        JSON.stringify({ v: OPENXML_PROTOCOL_VERSION, type: "run", job }) +
          "\n",
      );
      await done;
      const result = this.readResult<T>(job, action);
      if (!result) {
        this.keepFailure(job);
        return {
          ok: false,
          error: {
            kind: "environment",
            code: OPENXML_ERROR_CODES.environment,
            message: `助手结果缺失或与当前任务不符。${this.stderrTail()}`,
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

  /** execute 由队列串行调用，首个任务等到 ready 后才能交接进程。 */
  private async ensureStarted(
    timeoutMs: number,
  ): Promise<ChildProcessWithoutNullStreams> {
    if (this.child) return this.child;
    if (!this.location) throw new OpenXmlEnvironmentError("找不到助手二进制。");
    const child = spawn(this.location.binary, ["--workspace", this.folder], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    this.stderr = "";
    const fail = (reason: string) => {
      // 超时进程的迟到事件不能打断刚拉起的新进程。
      if (child === this.child) this.stop(reason + this.stderrTail());
    };
    child.stderr.on("data", (chunk: Buffer) => {
      if (child === this.child)
        this.stderr = (this.stderr + chunk.toString("utf8")).slice(-2000);
    });
    child.once("error", (error) => fail("助手启动失败：" + error.message));
    child.stdin.on("error", (error) => fail("助手通信失败：" + error.message));
    child.once("exit", (code) =>
      fail(`助手进程已退出（code ${code ?? "null"}）。`),
    );
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      if (this.child !== child || !this.pending) return;
      let message: OpenXmlReadyMessage | OpenXmlDoneMessage;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message?.type !== "ready" && message?.type !== "done") return;
      if (
        message.v !== OPENXML_PROTOCOL_VERSION ||
        (message.type === "ready" &&
          message.protocol !== OPENXML_PROTOCOL_VERSION)
      ) {
        fail("助手协议版本不匹配。");
        return;
      }
      const job = message.type === "ready" ? null : message.job;
      if (job !== this.pending.job) return;
      this.pending.resolve();
      this.pending = null;
    });
    await this.waitForMessage(null, timeoutMs);
    return child;
  }

  private waitForMessage(job: string | null, timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          this.stop(
            job === null
              ? "助手启动超时，已终止进程。"
              : "助手任务超时，已终止进程。",
          ),
        timeoutMs,
      );
      this.pending = {
        job,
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

  private readResult<T>(
    job: string,
    action: string,
  ): OpenXmlResultFile<T> | null {
    const path = join(this.folder, "openxml-jobs", job, "result.json");
    if (!existsSync(path)) return null;
    try {
      const result = JSON.parse(
        readFileSync(path, "utf8"),
      ) as OpenXmlResultFile<T>;
      if (
        result?.v !== OPENXML_PROTOCOL_VERSION ||
        result.job !== job ||
        typeof result.ok !== "boolean" ||
        (result.ok && result.action !== action)
      )
        return null;
      return result;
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
