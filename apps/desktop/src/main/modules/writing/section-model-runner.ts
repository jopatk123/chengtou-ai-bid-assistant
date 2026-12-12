import { responseTokenBudget } from "./response-table";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  GenerateSectionModelRequest,
  GenerateSectionModelResult,
  SectionModelRunState,
  SectionModelTask,
} from "@chengtou/contracts";
import { sectionPreviewBlocks } from "../../infra/content/section-html-blocks";
import { completeText } from "../../infra/ai/chat-completions";
import { withProject } from "../../infra/db/project-transaction";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { PROJECT_SCHEMA_VERSION } from "../../project-schema";
import { readSectionGenerationInputFromDatabase } from "./section-generation-input";
import { prepareSectionModelMaterial } from "./section-model-material";
import {
  checkSectionModelReply,
  prepareSectionModelPreview,
} from "./section-model-preview";
import {
  abandonedModelRuns,
  finishModelRun,
  insertModelRun,
  interruptAbandonedModelRuns,
  latestModelCandidate,
  modelCandidateIsCurrent,
  latestModelRun,
  listModelRuns,
  readModelRun,
  type ModelRunFinish,
} from "./section-model-runs";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const revision = /^[a-f0-9]{64}$/;

function validChapter(chapterId: unknown): chapterId is string {
  return (
    typeof chapterId === "string" &&
    chapterId.length > 0 &&
    chapterId.length <= 512
  );
}

function validRunId(id: unknown): id is string {
  return typeof id === "string" && uuid.test(id);
}

function activeKey(folder: string, chapterId: string, id: string): string {
  return JSON.stringify([folder, chapterId, id]);
}

type Received = Awaited<ReturnType<typeof completeText>>;

function finishResponse(
  db: DatabaseSync,
  chapterId: string,
  inputKey: string,
  preview: Extract<
    ReturnType<typeof prepareSectionModelPreview>,
    { status: "ready" }
  >,
  apiKey: string,
  reply: Received,
): ModelRunFinish {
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
  const input = readSectionGenerationInputFromDatabase(db, chapterId, {
    includeContextMaterials: false,
  });
  if (input.status !== "ready" || input.inputKey !== inputKey)
    return { ...timing, status: "input_changed", responseText: reply.content };
  const response = checkSectionModelReply(chapterId, preview, reply.content);
  if (response.status !== "ready")
    return {
      ...timing,
      status: "failed",
      responseText: reply.content,
      failure:
        response.reason === "markup"
          ? { phase: "output", reason: "markup", line: response.line }
          : { phase: "output", reason: response.reason },
    };
  if (response.markdown.includes(apiKey))
    return {
      ...timing,
      status: "failed",
      failure: { phase: "output", reason: "credential_echo" },
    };
  return {
    ...timing,
    status: "completed",
    responseText: reply.content,
    body: {
      html: response.html,
      markdown: response.markdown,
      citations: response.citations,
      facts: response.facts,
      knowledge: response.knowledge,
    },
  };
}

export class SectionModelRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly settings: Pick<TextModelSettingsStore, "select">,
    private readonly send: typeof completeText = completeText,
  ) {}

  read(folder: string, chapterId: string): SectionModelRunState {
    if (!validChapter(chapterId)) throw new Error("无效的章节编号。");
    return withProject(folder, (db) => {
      interruptAbandonedModelRuns(db, chapterId, this.workerId, Date.now());
      const latest = latestModelRun(db, chapterId);
      const stored = latestModelCandidate(db, chapterId);
      if (!stored) return { latest, candidate: null };
      const input = readSectionGenerationInputFromDatabase(db, chapterId, {
        includeContextMaterials: false,
      });
      return {
        latest,
        candidate: {
          id: stored.id,
          model: stored.model,
          markdown: stored.body.markdown,
          blocks: sectionPreviewBlocks(stored.body.html),
          citations: stored.body.citations,
          savedAt: stored.savedAt,
          needsReview:
            input.status !== "ready" ||
            !modelCandidateIsCurrent(db, stored, input.inputKey),
        },
      };
    });
  }

  list(folder: string, projectId: string): SectionModelTask[] {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    let project: { id: string; name: string };
    try {
      db.exec("BEGIN");
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (
        typeof version !== "number" ||
        version < 22 ||
        version > PROJECT_SCHEMA_VERSION
      )
        return [];
      const name = db
        .prepare("SELECT name FROM project WHERE id=?")
        .get(projectId)?.name;
      if (typeof name !== "string") return [];
      project = { id: projectId, name };
      if (!abandonedModelRuns(db, null, this.workerId, Date.now()).length)
        return listModelRuns(db, project);
    } finally {
      db.close();
    }
    // Recheck under the write lock before marking a run interrupted.
    return withProject(folder, (writer) => {
      interruptAbandonedModelRuns(writer, null, this.workerId, Date.now());
      return listModelRuns(writer, project);
    });
  }

  cancel(folder: string, chapterId: string, id: string): boolean {
    if (!validChapter(chapterId) || !validRunId(id)) return false;
    const controller = this.active.get(activeKey(folder, chapterId, id));
    controller?.abort();
    return Boolean(controller);
  }

  async generate(
    folder: string,
    chapterId: string,
    request: GenerateSectionModelRequest,
  ): Promise<GenerateSectionModelResult> {
    if (
      !validChapter(chapterId) ||
      !validRunId(request?.runId) ||
      typeof request.reviewKey !== "string" ||
      !revision.test(request.reviewKey) ||
      typeof request.settingsRevision !== "string" ||
      !revision.test(request.settingsRevision)
    )
      return { status: "invalid_request" };
    const { runId, reviewKey, settingsRevision } = request;
    const prepared = withProject(folder, (db) => {
      const now = Date.now();
      interruptAbandonedModelRuns(db, chapterId, this.workerId, now);
      const existing = readModelRun(db, chapterId, runId);
      if (existing) return { status: "stored", run: existing } as const;
      const input = readSectionGenerationInputFromDatabase(db, chapterId);
      const material = prepareSectionModelMaterial(input);
      if (
        input.status !== "ready" ||
        material.status !== "ready" ||
        material.reviewKey !== reviewKey
      )
        return { status: "input_changed" } as const;
      const selected = this.settings.select(settingsRevision);
      if (selected.status !== "ready") return selected;
      const preview = prepareSectionModelPreview(material);
      if (preview.status !== "ready")
        return { status: "request_limit" } as const;
      if (
        preview.messages.some(({ content }) =>
          content.includes(selected.model.apiKey),
        )
      )
        return { status: "sensitive_material" } as const;
      const started = insertModelRun(db, {
        id: runId,
        chapterId,
        planId: input.plan.id,
        inputKey: input.inputKey,
        requestKey: preview.requestKey,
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
        inputKey: input.inputKey,
        preview,
        words: input.plan.fields.targetWords,
      } as const;
    });
    if (prepared.status !== "ready") return prepared;

    const { model, inputKey, preview, words } = prepared;
    const key = activeKey(folder, chapterId, runId);
    const controller = new AbortController();
    this.active.set(key, controller);
    try {
      // 逐项匹配的工作量取决于条款和候选事实，不能用章节目标字数估算。
      const tokens = preview.response
        ? responseTokenBudget(preview.response)
        : Math.max(
            4096,
            Math.min(16_000, words * 3 + 2048 + preview.factRefs.length * 64),
          );
      const received = await this.send(
        model,
        preview.messages,
        tokens,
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
        const result = finishResponse(
          db,
          chapterId,
          inputKey,
          preview,
          model.apiKey,
          response,
        );
        finishModelRun(db, runId, this.workerId, result);
        const run = readModelRun(db, chapterId, runId);
        if (!run) throw new Error("模型调用记录已丢失。");
        return { status: "stored", run };
      });
    } finally {
      this.active.delete(key);
    }
  }
}
