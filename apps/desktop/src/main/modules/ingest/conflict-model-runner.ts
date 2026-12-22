import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  RunSourceConflictModelRequest,
  RunSourceConflictModelResult,
  SourceConflictModelMaterialReview,
  SourceConflictModelState,
  SourceConflictModelTask,
} from "@chengtou/contracts";
import { completeText, textOutputLimit } from "../../infra/ai/chat-completions";
import { withTextGeneration } from "../../infra/ai/glm-models";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withProject } from "../../infra/db/project-transaction";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { addendumConflicts } from "../analysis/addendum-conflicts";
import {
  PROJECT_SCHEMA_VERSION,
  SOURCE_CONFLICT_MODEL_SCHEMA_VERSION,
} from "../../project-schema";
import { readConflictModelBasis } from "./conflict-model-basis";
import {
  checkConflictModelReply,
  prepareConflictModelRequest,
  readConflictModelMaterialReview,
  type ConflictModelRequest,
} from "./conflict-model-material";
import {
  abandonedConflictRuns,
  finishConflictRun,
  insertConflictRun,
  interruptAbandonedConflictRuns,
  latestCompletedConflictRun,
  latestConflictRun,
  listConflictRuns,
  readConflictRun,
  type ConflictRunFinish,
} from "./conflict-model-runs";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const revision = /^[a-f0-9]{64}$/;

type Received = Awaited<ReturnType<typeof completeText>>;
type Ready = Extract<ConflictModelRequest, { status: "ready" }>;

function activeKey(folder: string, id: string): string {
  return JSON.stringify([folder, id]);
}

function stateFromDatabase(db: DatabaseSync): SourceConflictModelState {
  const basis = readConflictModelBasis(db);
  const completed = latestCompletedConflictRun(db);
  const current =
    basis.status === "ready" && completed?.basisKey === basis.basisKey;
  return {
    basis: basis.status,
    basisKey: basis.status === "ready" ? basis.basisKey : null,
    findings: !completed ? "none" : current ? "current" : "stale",
    latest: latestConflictRun(db),
    identified: current ? completed.findings : [],
    reviewBlocks: basis.status === "ready" ? basis.reviewBlocks.length : 0,
    excludedSensitive: basis.status === "ready" ? basis.excludedSensitive : 0,
  };
}

function finishResponse(
  db: DatabaseSync,
  request: Ready,
  apiKey: string,
  reply: Received,
): ConflictRunFinish {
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
  const basis = readConflictModelBasis(db);
  if (basis.status !== "ready" || basis.basisKey !== request.basisKey)
    return { ...timing, status: "input_changed", responseText: reply.content };
  const checked = checkConflictModelReply(reply.content, request);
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
    findings: checked.findings,
  };
}

/** 识别出新的待确认条款时，已锁定的工作范围不再对应当前条款，导入步骤转为待复核。 */
function markLockedImportStale(db: DatabaseSync): void {
  if (
    !addendumConflicts(db).some((conflict) => conflict.decision === "pending")
  )
    return;
  db.exec(
    "UPDATE step_state SET status='stale' WHERE step_key='import' AND status='completed'",
  );
}

/** 补遗冲突的模型补充识别（`source.detectConflicts`）：一次结构化调用，结果按材料复核后才进入对照。 */
export class ConflictModelRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly settings: Pick<TextModelSettingsStore, "select">,
    private readonly send: typeof completeText = completeText,
  ) {}

  read(folder: string): SourceConflictModelState {
    return withProject(folder, (db) => {
      interruptAbandonedConflictRuns(db, this.workerId, Date.now());
      return stateFromDatabase(db);
    });
  }

  material(folder: string): SourceConflictModelMaterialReview {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    try {
      db.exec("BEGIN");
      return readConflictModelMaterialReview(db);
    } finally {
      db.close();
    }
  }

  list(folder: string, projectId: string): SourceConflictModelTask[] {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    let project: { id: string; name: string };
    try {
      db.exec("BEGIN");
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (
        typeof version !== "number" ||
        version < SOURCE_CONFLICT_MODEL_SCHEMA_VERSION ||
        version > PROJECT_SCHEMA_VERSION
      )
        return [];
      const name = db
        .prepare("SELECT name FROM project WHERE id=?")
        .get(projectId)?.name;
      if (typeof name !== "string") return [];
      project = { id: projectId, name };
      if (!abandonedConflictRuns(db, this.workerId, Date.now()).length)
        return listConflictRuns(db, project);
    } finally {
      db.close();
    }
    // 写锁内复核后再标记中断，避免把仍在运行的请求误记为中断。
    return withProject(folder, (writer) => {
      interruptAbandonedConflictRuns(writer, this.workerId, Date.now());
      return listConflictRuns(writer, project);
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
    request: RunSourceConflictModelRequest,
  ): Promise<RunSourceConflictModelResult> {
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
      interruptAbandonedConflictRuns(db, this.workerId, now);
      const existing = readConflictRun(db, runId);
      if (existing) return { status: "stored", run: existing } as const;
      const basis = readConflictModelBasis(db);
      if (basis.status !== "ready") return { status: basis.status } as const;
      if (basis.basisKey !== reviewKey)
        return { status: "input_changed" } as const;
      const preview = prepareConflictModelRequest(basis);
      if (preview.status !== "ready")
        return { status: preview.reason } as const;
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
      const started = insertConflictRun(db, {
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
        const finished = finishResponse(db, preview, model.apiKey, response);
        finishConflictRun(db, runId, this.workerId, finished);
        if (finished.status === "completed") markLockedImportStale(db);
        const run = readConflictRun(db, runId);
        if (!run) throw new Error("模型调用记录已丢失。");
        return { status: "stored", run };
      });
    } finally {
      this.active.delete(key);
    }
  }
}
