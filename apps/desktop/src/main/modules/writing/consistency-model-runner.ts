import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ConsistencyModelState,
  ConsistencyModelTask,
  RunConsistencyModelRequest,
  RunConsistencyModelResult,
} from "@chengtou/contracts";
import { completeText, textOutputLimit } from "../../infra/ai/chat-completions";
import { withTextGeneration } from "../../infra/ai/glm-models";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withProject } from "../../infra/db/project-transaction";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import {
  CONSISTENCY_MODEL_SCHEMA_VERSION,
  PROJECT_SCHEMA_VERSION,
} from "../../project-schema";
import { readConsistencyModelBasis } from "./consistency-model-basis";
import {
  checkConsistencyModelReply,
  prepareConsistencyModelRequest,
  type ConsistencyModelRequest,
} from "./consistency-model-material";
import {
  abandonedConsistencyRuns,
  finishConsistencyRun,
  insertConsistencyRun,
  interruptAbandonedConsistencyRuns,
  latestCompletedConsistencyRun,
  latestConsistencyRun,
  listConsistencyRuns,
  readConsistencyRun,
  type ConsistencyRunFinish,
} from "./consistency-model-runs";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const revision = /^[a-f0-9]{64}$/;

type Received = Awaited<ReturnType<typeof completeText>>;
type Ready = Extract<ConsistencyModelRequest, { status: "ready" }>;

function activeKey(folder: string, id: string): string {
  return JSON.stringify([folder, id]);
}

function stateFromDatabase(db: DatabaseSync): ConsistencyModelState {
  const basis = readConsistencyModelBasis(db);
  const completed = latestCompletedConsistencyRun(db);
  const current =
    basis.status === "ready" && completed?.basisKey === basis.basisKey;
  return {
    basis: basis.status,
    basisKey: basis.status === "ready" ? basis.basisKey : null,
    findings: !completed ? "none" : current ? "current" : "stale",
    latest: latestConsistencyRun(db),
    issues: current ? completed.issues : [],
    excludedSensitive: basis.status === "ready" ? basis.excludedSensitive : 0,
  };
}

function finishResponse(
  db: DatabaseSync,
  request: Ready,
  apiKey: string,
  reply: Received,
): ConsistencyRunFinish {
  const timing = {
    finishedAt: new Date().toISOString(),
    elapsedMs: reply.elapsedMs,
    usage: reply.usage,
  };
  if (!reply.ok)
    return {
      ...timing,
      status: reply.reason === "cancelled" ? "cancelled" : "failed",
      failure: {
        phase: "transport",
        reason: reply.reason,
        httpStatus: reply.httpStatus,
      },
    };
  if (reply.content.includes(apiKey))
    return {
      ...timing,
      status: "failed",
      failure: { phase: "output", reason: "credential_echo" },
    };
  const basis = readConsistencyModelBasis(db);
  if (basis.status !== "ready" || basis.basisKey !== request.basisKey)
    return { ...timing, status: "input_changed", responseText: reply.content };
  const checked = checkConsistencyModelReply(reply.content, basis);
  if (checked.status !== "ready")
    return {
      ...timing,
      status: "failed",
      responseText: reply.content,
      failure: { phase: "output", reason: checked.reason },
    };
  return {
    ...timing,
    status: "completed",
    responseText: reply.content,
    issues: checked.issues,
  };
}

/** 模型核对（`writing.consistency`）：一次结构化调用，结果逐条按材料复核后才采用。 */
export class ConsistencyModelRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly settings: Pick<TextModelSettingsStore, "select">,
    private readonly send: typeof completeText = completeText,
  ) {}

  read(folder: string): ConsistencyModelState {
    return withProject(folder, (db) => {
      interruptAbandonedConsistencyRuns(db, this.workerId, Date.now());
      return stateFromDatabase(db);
    });
  }

  list(folder: string, projectId: string): ConsistencyModelTask[] {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    let project: { id: string; name: string };
    try {
      db.exec("BEGIN");
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (
        typeof version !== "number" ||
        version < CONSISTENCY_MODEL_SCHEMA_VERSION ||
        version > PROJECT_SCHEMA_VERSION
      )
        return [];
      const name = db
        .prepare("SELECT name FROM project WHERE id=?")
        .get(projectId)?.name;
      if (typeof name !== "string") return [];
      project = { id: projectId, name };
      if (!abandonedConsistencyRuns(db, this.workerId, Date.now()).length)
        return listConsistencyRuns(db, project);
    } finally {
      db.close();
    }
    // 写锁内复核后再标记中断，避免把仍在运行的请求误记为中断。
    return withProject(folder, (writer) => {
      interruptAbandonedConsistencyRuns(writer, this.workerId, Date.now());
      return listConsistencyRuns(writer, project);
    });
  }

  cancel(folder: string, runId: string): boolean {
    if (typeof runId !== "string" || !uuid.test(runId)) return false;
    const controller = this.active.get(activeKey(folder, runId));
    controller?.abort();
    return Boolean(controller);
  }

  async run(
    folder: string,
    request: RunConsistencyModelRequest,
  ): Promise<RunConsistencyModelResult> {
    if (
      !request ||
      typeof request.runId !== "string" ||
      !uuid.test(request.runId) ||
      typeof request.reviewKey !== "string" ||
      !revision.test(request.reviewKey) ||
      typeof request.settingsRevision !== "string" ||
      !revision.test(request.settingsRevision)
    )
      return { status: "invalid_request" };
    const { runId, reviewKey, settingsRevision } = request;
    const prepared = withProject(folder, (db) => {
      const now = Date.now();
      interruptAbandonedConsistencyRuns(db, this.workerId, now);
      const existing = readConsistencyRun(db, runId);
      if (existing) return { status: "stored", run: existing } as const;
      const basis = readConsistencyModelBasis(db);
      if (basis.status === "outline_required")
        return { status: "outline_required" } as const;
      if (basis.status === "no_sections")
        return { status: "no_sections" } as const;
      if (basis.status !== "ready" || basis.basisKey !== reviewKey)
        return { status: "input_changed" } as const;
      const preview = prepareConsistencyModelRequest(basis);
      if (preview.status !== "ready")
        return { status: "request_limit" } as const;
      if (containsLabeledSensitiveText(preview.materialJson))
        return { status: "sensitive_material" } as const;
      const selected = this.settings.select(settingsRevision);
      if (selected.status !== "ready") return selected;
      if (
        preview.messages.some(({ content }) =>
          content.includes(selected.model.apiKey),
        )
      )
        return { status: "sensitive_material" } as const;
      const started = insertConsistencyRun(db, {
        id: runId,
        basisKey: preview.basisKey,
        workerId: this.workerId,
        workerPid: process.pid,
        expiresAt: now + selected.model.timeoutMs + 10_000,
        startedAt: new Date(now).toISOString(),
        model: selected.model.model,
        requestJson: preview.requestJson,
      });
      if (!started) return { status: "already_running" } as const;
      return {
        status: "ready",
        model: selected.model,
        request: preview,
      } as const;
    });
    if (prepared.status !== "ready") return prepared;

    const { model, request: preview } = prepared;
    const key = activeKey(folder, runId);
    const controller = new AbortController();
    this.active.set(key, controller);
    try {
      const received = await this.send(
        withTextGeneration(model),
        preview.messages,
        textOutputLimit,
        controller.signal,
      );
      return withProject(folder, (db) => {
        const response =
          controller.signal.aborted && received.ok
            ? {
                ok: false as const,
                reason: "cancelled" as const,
                elapsedMs: received.elapsedMs,
                usage: received.usage,
              }
            : received;
        finishConsistencyRun(
          db,
          runId,
          this.workerId,
          finishResponse(db, preview, model.apiKey, response),
        );
        const run = readConsistencyRun(db, runId);
        if (!run) throw new Error("模型调用记录已丢失。");
        return { status: "stored", run };
      });
    } finally {
      this.active.delete(key);
    }
  }
}
