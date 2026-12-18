import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  FactDraftState,
  FactDraftTask,
  RunFactDraftRequest,
  RunFactDraftResult,
} from "@chengtou/contracts";
import { completeText, textOutputLimit } from "../../infra/ai/chat-completions";
import { withTextGeneration } from "../../infra/ai/glm-models";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withProject } from "../../infra/db/project-transaction";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import {
  FACT_DRAFT_SCHEMA_VERSION,
  PROJECT_SCHEMA_VERSION,
} from "../../project-schema";
import { readFactDraftBasis } from "./fact-draft-basis";
import {
  checkFactDraftReply,
  prepareFactDraftRequest,
  type FactDraftRequest,
} from "./fact-draft-material";
import {
  abandonedDraftRuns,
  finishDraftRun,
  insertDraftRun,
  interruptAbandonedDraftRuns,
  latestCompletedDraftRun,
  latestDraftRun,
  listDraftRuns,
  readDraftRun,
  type DraftRunFinish,
} from "./fact-draft-runs";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const revision = /^[a-f0-9]{64}$/;

type Received = Awaited<ReturnType<typeof completeText>>;
type Ready = Extract<FactDraftRequest, { status: "ready" }>;

function activeKey(folder: string, id: string): string {
  return JSON.stringify([folder, id]);
}

function stateFromDatabase(db: DatabaseSync): FactDraftState {
  const basis = readFactDraftBasis(db);
  const completed = latestCompletedDraftRun(db);
  const current =
    basis.status === "ready" && completed?.basisKey === basis.basisKey;
  return {
    basis: basis.status === "ready" ? "ready" : basis.status,
    basisKey: basis.status === "ready" ? basis.basisKey : null,
    findings: !completed ? "none" : current ? "current" : "stale",
    latest: latestDraftRun(db),
    ...(current && {
      draft: {
        runId: completed.id,
        model: completed.model,
        draftedAt: completed.finishedAt,
        groups: completed.groups,
      },
    }),
    excludedSensitive: basis.status === "ready" ? basis.excludedSensitive : 0,
    ...(basis.status === "ready" && {
      libraryReview: {
        ...basis.evidence.library,
        knowledge: basis.evidence.knowledge.map(
          ({ documentTitle, heading, text, location, documentVersion }) => ({
            documentTitle,
            heading,
            text,
            location,
            documentVersion,
          }),
        ),
      },
    }),
    librarySummary:
      basis.status === "ready"
        ? basis.librarySummary
        : { company: false, certificates: 0, performances: 0 },
  };
}

function finishResponse(
  db: DatabaseSync,
  request: Ready,
  apiKey: string,
  reply: Received,
): DraftRunFinish {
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
  const basis = readFactDraftBasis(db);
  if (basis.status !== "ready" || basis.basisKey !== request.basisKey)
    return { ...timing, status: "input_changed", responseText: reply.content };
  const checked = checkFactDraftReply(
    reply.content,
    basis.strategy,
    basis.evidence,
  );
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
    groups: checked.groups,
  };
}

/** 事实起草（`facts.draft`）：一次结构化调用，候选须人工采用才进入事实表。 */
export class FactDraftRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly settings: Pick<TextModelSettingsStore, "select">,
    private readonly send: typeof completeText = completeText,
  ) {}

  read(folder: string): FactDraftState {
    return withProject(folder, (db) => {
      interruptAbandonedDraftRuns(db, this.workerId, Date.now());
      return stateFromDatabase(db);
    });
  }

  list(folder: string, projectId: string): FactDraftTask[] {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    let project: { id: string; name: string };
    try {
      db.exec("BEGIN");
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (
        typeof version !== "number" ||
        version < FACT_DRAFT_SCHEMA_VERSION ||
        version > PROJECT_SCHEMA_VERSION
      )
        return [];
      const name = db
        .prepare("SELECT name FROM project WHERE id=?")
        .get(projectId)?.name;
      if (typeof name !== "string") return [];
      project = { id: projectId, name };
      if (!abandonedDraftRuns(db, this.workerId, Date.now()).length)
        return listDraftRuns(db, project);
    } finally {
      db.close();
    }
    // 写锁内复核后再标记中断，避免把仍在运行的请求误记为中断。
    return withProject(folder, (writer) => {
      interruptAbandonedDraftRuns(writer, this.workerId, Date.now());
      return listDraftRuns(writer, project);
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
    request: RunFactDraftRequest,
  ): Promise<RunFactDraftResult> {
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
      interruptAbandonedDraftRuns(db, this.workerId, now);
      const existing = readDraftRun(db, runId);
      if (existing) return { status: "stored", run: existing } as const;
      const basis = readFactDraftBasis(db);
      if (basis.status === "outline_required")
        return { status: "outline_required" } as const;
      if (basis.status !== "ready" || basis.basisKey !== reviewKey)
        return { status: "input_changed" } as const;
      const preview = prepareFactDraftRequest(basis);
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
      const started = insertDraftRun(db, {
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
        finishDraftRun(
          db,
          runId,
          this.workerId,
          finishResponse(db, preview, model.apiKey, response),
        );
        const run = readDraftRun(db, runId);
        if (!run) throw new Error("模型调用记录已丢失。");
        return { status: "stored", run };
      });
    } finally {
      this.active.delete(key);
    }
  }
}
