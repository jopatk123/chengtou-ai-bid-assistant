import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  FIGURE_IMAGE_PIXELS,
  imageGenerationMessage,
  isAssetId,
  type AssetImageTask,
  type RegenerateAssetRequest,
  type RegenerateAssetResult,
} from "@chengtou/contracts";
import {
  generateImage,
  imageGenerationDurationMs,
  type ImageGeneration,
  type ImageModel,
} from "../../infra/ai/image-generations";
import type { ImageModelSettingsStore } from "../../infra/config/image-model-settings";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { withProject } from "../../infra/db/project-transaction";
import {
  ASSET_IMAGE_RUN_SCHEMA_VERSION,
  PROJECT_SCHEMA_VERSION,
} from "../../project-schema";
import { failAssetGeneration } from "./asset-generation";
import {
  abandonedImageRuns,
  finishImageRun,
  insertImageRun,
  interruptAbandonedImageRuns,
  listImageRuns,
  readImageRun,
  type AssetImageRunFinish,
} from "./asset-image-runs";
import { readAssetFigureSize } from "./asset-references";
import {
  AssetWriteError,
  readProjectAssetFromDatabase,
  storeAssetBytes,
} from "./assets";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const revision = /^[a-f0-9]{64}$/;
/** 运行记录过期后仍不结束才视为孤儿，留出收尾时间。 */
const EXPIRY_MARGIN_MS = 10_000;

type Received = ImageGeneration & { elapsedMs: number };

function validRequest(value: unknown): value is RegenerateAssetRequest {
  if (typeof value !== "object" || value === null) return false;
  const { runId, settingsRevision, expectedSize, expectedUpdatedAt } =
    value as Record<string, unknown>;
  return (
    typeof runId === "string" &&
    uuid.test(runId) &&
    typeof settingsRevision === "string" &&
    revision.test(settingsRevision) &&
    typeof expectedUpdatedAt === "string" &&
    typeof expectedSize === "string"
  );
}

function activeKey(folder: string, runId: string): string {
  return JSON.stringify([folder, runId]);
}

/**
 * 图像请求的并发闸门（FR-TSK-07）：同时进行的请求数不超过配置的上限，
 * 其余按到达顺序排队；排队中的请求可以取消，取消后不占名额。
 */
class ImageQueue {
  private readonly waiting: {
    grant: () => void;
    cancel: () => void;
  }[] = [];
  private inFlight = 0;
  private limit = 1;

  acquire(limit: number, signal: AbortSignal): Promise<boolean> {
    this.limit = limit;
    if (signal.aborted) return Promise.resolve(false);
    if (!this.waiting.length && this.inFlight < limit) {
      this.inFlight += 1;
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const waiter = {
        grant: () => {
          signal.removeEventListener("abort", waiter.cancel);
          this.inFlight += 1;
          resolve(true);
        },
        cancel: () => {
          const index = this.waiting.indexOf(waiter);
          if (index >= 0) this.waiting.splice(index, 1);
          resolve(false);
        },
      };
      signal.addEventListener("abort", waiter.cancel, { once: true });
      this.waiting.push(waiter);
    });
  }

  release(): void {
    this.inFlight -= 1;
    while (this.inFlight < this.limit && this.waiting.length)
      this.waiting.shift()?.grant();
  }
}

/**
 * 把一次调用的结果落到资源和运行记录上。
 * 请求期间资源记录变了（改提示词、替换、删除）就不落盘，结果记为 `input_changed`。
 */
function settle(
  db: DatabaseSync,
  folder: string,
  assetId: string,
  expected: {
    updatedAt: string;
    prompt: string;
    size: string;
    defaultSize: keyof typeof FIGURE_IMAGE_PIXELS;
  },
  model: ImageModel,
  received: Received,
): AssetImageRunFinish {
  const timing = {
    finishedAt: new Date().toISOString(),
    elapsedMs: received.elapsedMs,
  };
  const current = readProjectAssetFromDatabase(db, assetId);
  if (
    !current ||
    current.updatedAt !== expected.updatedAt ||
    current.prompt?.trim() !== expected.prompt ||
    FIGURE_IMAGE_PIXELS[
      readAssetFigureSize(db, assetId) ?? expected.defaultSize
    ] !== expected.size
  )
    return { ...timing, status: "input_changed" };
  if (received.ok) {
    try {
      // 取消只中止未完成的请求：图片已完整取回时照常落盘，不浪费这次生成。
      const asset = storeAssetBytes(
        db,
        folder,
        assetId,
        received.bytes,
        model.model,
      );
      return {
        ...timing,
        status: "completed",
        usage: received.usage,
        output: {
          sha256: asset.sha256,
          format: received.image.format,
          width: received.image.width,
          height: received.image.height,
          sizeBytes: asset.sizeBytes,
        },
      };
    } catch (error) {
      if (!(error instanceof AssetWriteError)) throw error;
      received = {
        ok: false,
        phase: "output",
        reason: "storage",
        elapsedMs: received.elapsedMs,
      };
    }
  }

  // 取消不改动资源：它保持生成前的状态，用户可以再次生成。
  if (received.reason === "cancelled")
    return { ...timing, status: "cancelled" };
  failAssetGeneration(db, folder, assetId, imageGenerationMessage(received));
  return {
    ...timing,
    status: "failed",
    failure: {
      phase: received.phase,
      reason: received.reason,
      ...(received.httpStatus !== undefined && {
        httpStatus: received.httpStatus,
      }),
    },
  };
}

/**
 * AI 图片生成（`asset.regenerate`，FR-WRT-13）：按资源记录里的提示词和当前正文里
 * 配图的版式比例请求图像模型，图片落盘为项目资源。
 */
export class AssetImageRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, AbortController>();
  private readonly queue = new ImageQueue();
  private readonly activeAssets = new Set<string>();

  constructor(
    private readonly settings: Pick<ImageModelSettingsStore, "select">,
    private readonly send: typeof generateImage = generateImage,
  ) {}

  list(folder: string, projectId: string): AssetImageTask[] {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    let project: { id: string; name: string };
    try {
      db.exec("BEGIN");
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (
        typeof version !== "number" ||
        version < ASSET_IMAGE_RUN_SCHEMA_VERSION ||
        version > PROJECT_SCHEMA_VERSION
      )
        return [];
      const name = db
        .prepare("SELECT name FROM project WHERE id=?")
        .get(projectId)?.name;
      if (typeof name !== "string") return [];
      project = { id: projectId, name };
      if (!abandonedImageRuns(db, this.workerId, Date.now()).length)
        return listImageRuns(db, project);
    } finally {
      db.close();
    }
    // 确认仍无人接手后，才在写事务里把记录记为中断。
    return withProject(folder, (writer) => {
      interruptAbandonedImageRuns(writer, this.workerId, Date.now());
      return listImageRuns(writer, project);
    });
  }

  cancel(folder: string, runId: unknown): boolean {
    if (typeof runId !== "string" || !uuid.test(runId)) return false;
    const controller = this.active.get(activeKey(folder, runId));
    controller?.abort();
    return Boolean(controller);
  }

  /** 核对资源、模型配置和提示词，得出这次生成要发送的内容；不写库。 */
  private inspect(db: DatabaseSync, assetId: string, settingsRevision: string) {
    const asset = readProjectAssetFromDatabase(db, assetId);
    if (!asset) return { status: "not_found" } as const;
    if (asset.kind !== "ai_image")
      return { status: "unsupported", kind: asset.kind } as const;
    const selected = this.settings.select(settingsRevision);
    if (selected.status !== "ready") return selected;
    const prompt = asset.prompt?.trim() ?? "";
    if (!prompt) return { status: "invalid_request" } as const;
    if (
      containsLabeledSensitiveText(prompt) ||
      prompt.includes(selected.model.apiKey)
    )
      return { status: "sensitive_material" } as const;
    const size =
      FIGURE_IMAGE_PIXELS[
        readAssetFigureSize(db, assetId) ?? selected.model.defaultSize
      ];
    return {
      status: "ready",
      asset,
      model: selected.model,
      prompt,
      size,
    } as const;
  }

  async regenerate(
    folder: string,
    assetId: unknown,
    request: unknown,
  ): Promise<RegenerateAssetResult> {
    if (!isAssetId(assetId) || !validRequest(request))
      return { status: "invalid_request" };
    const { runId, settingsRevision } = request;
    const prepared = withProject(folder, (db) => {
      interruptAbandonedImageRuns(db, this.workerId, Date.now());
      const existing = readImageRun(db, runId);
      if (existing)
        return existing.assetId === assetId
          ? ({ status: "stored", run: existing } as const)
          : ({ status: "invalid_request" } as const);
      return this.inspect(db, assetId, settingsRevision);
    });
    if (prepared.status !== "ready") return prepared;

    const key = activeKey(folder, runId);
    const assetKey = activeKey(folder, assetId);
    if (this.active.has(key) || this.activeAssets.has(assetKey))
      return { status: "already_running" };
    if (
      prepared.asset.updatedAt !== request.expectedUpdatedAt ||
      prepared.size !== request.expectedSize
    )
      return { status: "input_changed" };
    const controller = new AbortController();
    this.active.set(key, controller);
    this.activeAssets.add(assetKey);
    try {
      const granted = await this.queue.acquire(
        prepared.model.concurrency,
        controller.signal,
      );
      if (!granted) return { status: "cancelled" };
      try {
        if (controller.signal.aborted) return { status: "cancelled" };
        // 排队期间资源或配置可能已变：登记前再核对一次，发送的内容始终是用户确认过的那一份。
        const started = withProject(folder, (db) => {
          const now = Date.now();
          interruptAbandonedImageRuns(db, this.workerId, now);
          const existing = readImageRun(db, runId);
          if (existing)
            return existing.assetId === assetId
              ? ({ status: "stored", run: existing } as const)
              : ({ status: "invalid_request" } as const);
          const inspected = this.inspect(db, assetId, settingsRevision);
          if (inspected.status !== "ready") return inspected;
          if (
            inspected.asset.updatedAt !== prepared.asset.updatedAt ||
            inspected.size !== prepared.size ||
            inspected.prompt !== prepared.prompt
          )
            return { status: "input_changed" } as const;
          const inserted = insertImageRun(db, {
            id: runId,
            assetId,
            workerId: this.workerId,
            workerPid: process.pid,
            expiresAt:
              now +
              imageGenerationDurationMs(inspected.model) +
              EXPIRY_MARGIN_MS,
            startedAt: new Date(now).toISOString(),
            model: inspected.model.model,
            size: inspected.size,
            prompt: inspected.prompt,
          });
          if (!inserted) return { status: "already_running" } as const;
          return {
            status: "ready",
            model: inspected.model,
            prompt: inspected.prompt,
            size: inspected.size,
            updatedAt: inspected.asset.updatedAt,
          } as const;
        });
        if (started.status !== "ready") return started;
        const received = await this.send(
          started.model,
          started.prompt,
          started.size,
          controller.signal,
        );
        return withProject(folder, (db) => {
          // 记录已不在运行（被判定为孤儿或已被清理）时不再改动资源。
          if (readImageRun(db, runId)?.status === "running")
            finishImageRun(
              db,
              runId,
              this.workerId,
              settle(
                db,
                folder,
                assetId,
                {
                  updatedAt: started.updatedAt,
                  prompt: started.prompt,
                  size: started.size,
                  defaultSize: started.model.defaultSize,
                },
                started.model,
                received,
              ),
            );
          const run = readImageRun(db, runId);
          return run ? { status: "stored", run } : { status: "not_found" };
        });
      } finally {
        this.queue.release();
      }
    } finally {
      this.active.delete(key);
      this.activeAssets.delete(assetKey);
    }
  }
}
