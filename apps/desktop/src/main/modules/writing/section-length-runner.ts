import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  countSectionText,
  type AdjustSectionLengthRequest,
  type AdjustSectionLengthResult,
  type SectionLengthAdjustState,
  type SectionLengthDirection,
  type SectionLengthTask,
} from "@chengtou/contracts";
import { completeText } from "../../infra/ai/chat-completions";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withProject } from "../../infra/db/project-transaction";
import {
  sectionPreviewBlocks,
  sectionPreviewParagraphs,
} from "../../infra/content/section-html-blocks";
import {
  PROJECT_SCHEMA_VERSION,
  SECTION_LENGTH_SCHEMA_VERSION,
} from "../../project-schema";
import { factRefsAreCurrent } from "./section-fact-refs";
import { readSectionLengthInputFromDatabase } from "./section-length-input";
import {
  isSectionLengthDirection,
  readSectionLengthMaterialFromDatabase,
} from "./section-length-material";
import {
  checkSectionLengthReply,
  prepareSectionLengthPreview,
} from "./section-length-preview";
import {
  abandonedLengthRuns,
  finishLengthRun,
  insertLengthRun,
  interruptAbandonedLengthRuns,
  latestLengthCandidate,
  latestLengthRun,
  listLengthRuns,
  readLengthRun,
  type LengthRunFinish,
} from "./section-length-runs";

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
  direction: SectionLengthDirection,
  inputKey: string,
  preview: Extract<
    ReturnType<typeof prepareSectionLengthPreview>,
    { status: "ready" }
  >,
  apiKey: string,
  reply: Received,
): LengthRunFinish {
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
  const material = readSectionLengthMaterialFromDatabase(
    db,
    chapterId,
    direction,
  );
  if (material.status !== "ready" || material.inputKey !== inputKey)
    return { ...timing, status: "input_changed", responseText: reply.content };
  const response = checkSectionLengthReply(chapterId, preview, reply.content);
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
    },
  };
}

/** 字数调整（`writing.adjustLength`）：一次结构化调用，结果由用户核对后采用。 */
export class SectionLengthRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly settings: Pick<TextModelSettingsStore, "select">,
    private readonly send: typeof completeText = completeText,
  ) {}

  read(folder: string, chapterId: string): SectionLengthAdjustState {
    if (!validChapter(chapterId)) throw new Error("无效的章节编号。");
    return withProject(folder, (db) => {
      interruptAbandonedLengthRuns(db, chapterId, this.workerId, Date.now());
      const input = readSectionLengthInputFromDatabase(db, chapterId);
      const stored = latestLengthCandidate(db, chapterId);
      const blocks = stored ? sectionPreviewBlocks(stored.body.html) : [];
      return {
        basis: input.status,
        latest: latestLengthRun(db, chapterId),
        candidate: stored
          ? {
              id: stored.id,
              direction: stored.direction,
              targetWords: stored.targetWords,
              currentWords: stored.currentWords,
              words: countSectionText(sectionPreviewParagraphs(blocks)),
              markdown: stored.body.markdown,
              blocks,
              citations: stored.body.citations,
              model: stored.model,
              savedAt: stored.savedAt,
              needsReview:
                input.status !== "ready" ||
                input.inputKey !== stored.inputKey ||
                !factRefsAreCurrent(db, stored.body.facts),
            }
          : null,
      };
    });
  }

  list(folder: string, projectId: string): SectionLengthTask[] {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    let project: { id: string; name: string };
    try {
      db.exec("BEGIN");
      const version = db.prepare("PRAGMA user_version").get()?.user_version;
      if (
        typeof version !== "number" ||
        version < SECTION_LENGTH_SCHEMA_VERSION ||
        version > PROJECT_SCHEMA_VERSION
      )
        return [];
      const name = db
        .prepare("SELECT name FROM project WHERE id=?")
        .get(projectId)?.name;
      if (typeof name !== "string") return [];
      project = { id: projectId, name };
      if (!abandonedLengthRuns(db, null, this.workerId, Date.now()).length)
        return listLengthRuns(db, project);
    } finally {
      db.close();
    }
    // Recheck under the write lock before marking a run interrupted.
    return withProject(folder, (writer) => {
      interruptAbandonedLengthRuns(writer, null, this.workerId, Date.now());
      return listLengthRuns(writer, project);
    });
  }

  cancel(folder: string, chapterId: string, id: string): boolean {
    if (!validChapter(chapterId) || !validRunId(id)) return false;
    const controller = this.active.get(activeKey(folder, chapterId, id));
    controller?.abort();
    return Boolean(controller);
  }

  async adjust(
    folder: string,
    chapterId: string,
    request: AdjustSectionLengthRequest,
  ): Promise<AdjustSectionLengthResult> {
    if (
      !validChapter(chapterId) ||
      !validRunId(request?.runId) ||
      typeof request.reviewKey !== "string" ||
      !revision.test(request.reviewKey) ||
      typeof request.settingsRevision !== "string" ||
      !revision.test(request.settingsRevision) ||
      !isSectionLengthDirection(request.direction)
    )
      return { status: "invalid_request" };
    const { runId, reviewKey, settingsRevision, direction } = request;
    const prepared = withProject(folder, (db) => {
      const now = Date.now();
      interruptAbandonedLengthRuns(db, chapterId, this.workerId, now);
      const existing = readLengthRun(db, chapterId, runId);
      if (existing) return { status: "stored", run: existing } as const;
      const material = readSectionLengthMaterialFromDatabase(
        db,
        chapterId,
        direction,
      );
      if (material.status !== "ready")
        return { status: "blocked", reason: material.reason } as const;
      if (material.reviewKey !== reviewKey)
        return { status: "input_changed" } as const;
      const selected = this.settings.select(settingsRevision);
      if (selected.status !== "ready") return selected;
      const preview = prepareSectionLengthPreview(material);
      if (preview.status !== "ready")
        return { status: "request_limit" } as const;
      if (
        preview.messages.some(({ content }) =>
          content.includes(selected.model.apiKey),
        )
      )
        return { status: "blocked", reason: "sensitive_material" } as const;
      const started = insertLengthRun(db, {
        id: runId,
        chapterId,
        planId: material.planId,
        inputKey: material.inputKey,
        requestKey: preview.requestKey,
        workerId: this.workerId,
        workerPid: process.pid,
        expiresAt: now + selected.model.timeoutMs + 10_000,
        startedAt: new Date(now).toISOString(),
        model: selected.model.model,
        direction,
        targetWords: material.data.targetWords,
        currentWords: material.data.currentWords,
        requestJson: preview.requestJson,
      });
      if (!started) return { status: "already_running" } as const;
      return {
        status: "ready",
        model: selected.model,
        inputKey: material.inputKey,
        preview,
      } as const;
    });
    if (prepared.status !== "ready") return prepared;

    const { model, inputKey, preview } = prepared;
    const key = activeKey(folder, chapterId, runId);
    const controller = new AbortController();
    this.active.set(key, controller);
    try {
      const tokens = Math.max(
        4096,
        Math.min(16_000, preview.targetWords * 3 + 2048),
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
        finishLengthRun(
          db,
          runId,
          this.workerId,
          finishResponse(
            db,
            chapterId,
            direction,
            inputKey,
            preview,
            model.apiKey,
            response,
          ),
        );
        const run = readLengthRun(db, chapterId, runId);
        if (!run) throw new Error("模型调用记录已丢失。");
        return { status: "stored", run };
      });
    } finally {
      this.active.delete(key);
    }
  }
}
