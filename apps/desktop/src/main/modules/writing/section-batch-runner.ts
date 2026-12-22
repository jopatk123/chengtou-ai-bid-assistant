import { candidateWarnings } from "./candidate-review";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  GenerateSectionModelRequest,
  GenerateSectionModelResult,
  SectionBatchActionResult,
  SectionBatchCandidate,
  SectionBatchState,
  SectionBatchTask,
  StartSectionBatchRequest,
  StartSectionBatchResult,
} from "@chengtou/contracts";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import { withProject } from "../../infra/db/project-transaction";
import { readOutlineSelectionFromDatabase } from "../outline/outline-confirmation";
import {
  PROJECT_SCHEMA_VERSION,
  SECTION_BATCH_SCHEMA_VERSION,
} from "../../project-schema";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import {
  activeBatchId,
  finishBatchItem,
  insertBatch,
  listBatchSummaries,
  nextQueuedItem,
  readBatch,
  readBatchHeader,
  readBatchItem,
  recoverBatches,
  requeueBatchItem,
  setBatchStatus,
  staleBatchIds,
  startBatchItem,
  type BatchItemFinish,
  type BatchItemStart,
} from "./section-batch-store";
import { readSectionGenerationInputFromDatabase } from "./section-generation-input";
import { prepareSectionModelMaterial } from "./section-model-material";
import {
  hasRunningModelRun,
  interruptAbandonedModelRuns,
  latestModelCandidate,
  modelCandidateIsCurrent,
} from "./section-model-runs";

/** The single-section model path, so a batch item is validated and stored exactly like a manual run. */
export interface SectionBatchModels {
  generate(
    folder: string,
    chapterId: string,
    request: GenerateSectionModelRequest,
  ): Promise<GenerateSectionModelResult>;
  cancel(folder: string, chapterId: string, runId: string): boolean;
}

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const revision = /^[a-f0-9]{64}$/;
const maxItems = 200;
const maxConcurrency = 4;

function activeKey(folder: string, batchId: string) {
  return JSON.stringify([folder, batchId]);
}

type Active = {
  folder: string;
  batchId: string;
  paused: boolean;
  cancelled: boolean;
  inFlight: number;
};

type ActionStatus = SectionBatchActionResult["status"];

function validChapter(chapterId: unknown): chapterId is string {
  return (
    typeof chapterId === "string" &&
    chapterId.length > 0 &&
    chapterId.length <= 512
  );
}

function validRequest(
  request: StartSectionBatchRequest,
): request is StartSectionBatchRequest {
  if (
    !request ||
    typeof request !== "object" ||
    !uuid.test(request.batchId) ||
    !revision.test(request.settingsRevision) ||
    !Number.isSafeInteger(request.concurrency) ||
    request.concurrency < 1 ||
    request.concurrency > maxConcurrency ||
    !Array.isArray(request.items) ||
    request.items.length > maxItems
  )
    return false;
  const seen = new Set<string>();
  for (const item of request.items) {
    if (
      !item ||
      typeof item !== "object" ||
      !validChapter(item.chapterId) ||
      typeof item.reviewKey !== "string" ||
      !revision.test(item.reviewKey) ||
      seen.has(item.chapterId)
    )
      return false;
    seen.add(item.chapterId);
  }
  return true;
}

function toItemFinish(
  result: GenerateSectionModelResult,
  finishedAt: string,
): BatchItemFinish {
  if (result.status !== "stored")
    return { finishedAt, status: "blocked", reason: result.status };
  const { run } = result;
  const metrics = {
    finishedAt,
    runId: run.id,
    model: run.model,
    elapsedMs: run.elapsedMs,
    inputTokens: run.inputTokens,
    outputTokens: run.outputTokens,
  };
  switch (run.status) {
    case "completed":
      return { ...metrics, status: "completed" };
    case "failed":
      return { ...metrics, status: "failed", failure: run.failure };
    case "cancelled":
      return { ...metrics, status: "cancelled" };
    case "input_changed":
      return { ...metrics, status: "blocked", reason: "input_changed" };
    default:
      return { ...metrics, status: "interrupted" };
  }
}

/**
 * Queues approved sections through the single-section model path. Approval is bound
 * to each section's material fingerprint and the model settings revision, so a later
 * change blocks the item instead of sending different bytes.
 */
export class SectionBatchRunner {
  private readonly workerId = randomUUID();
  private readonly active = new Map<string, Active>();
  private readonly recovered = new Set<string>();

  constructor(
    private readonly models: SectionBatchModels,
    private readonly settings: Pick<TextModelSettingsStore, "select">,
  ) {}

  preview(folder: string): SectionBatchCandidate[] {
    this.ensureRecovered(folder);
    return withProject(folder, (db) => {
      interruptAbandonedModelRuns(db, null, this.workerId, Date.now());
      const outline = readOutlineSelectionFromDatabase(db);
      const tree = readWritingOutlineFromDatabase(db, outline);
      const adopted = new Set(
        db
          .prepare(
            "SELECT DISTINCT c.chapter_id FROM section_adoption a JOIN section_candidate c ON c.id=a.candidate_id",
          )
          .all()
          .map((row) => String(row.chapter_id)),
      );
      return tree
        .filter(({ isLeaf }) => isLeaf)
        .map((node) => {
          const material = prepareSectionModelMaterial(
            readSectionGenerationInputFromDatabase(db, node.id, {
              outline,
              tree,
            }),
          );
          const stored = latestModelCandidate(db, node.id);
          const current =
            material.status === "ready" &&
            modelCandidateIsCurrent(db, stored, material.inputKey)
              ? stored
              : null;
          const base = {
            chapterId: node.id,
            number: node.number,
            title: node.title,
            hasBody: adopted.has(node.id),
            hasCandidate: !!current,
            currentCandidateId: current?.id,
            targetWords:
              material.status === "ready"
                ? material.data.plan.targetWords
                : undefined,
            reviewReasons:
              current && material.status === "ready"
                ? candidateWarnings(current.body, material.data)
                : [],
            running: hasRunningModelRun(db, node.id),
          };
          return material.status === "ready"
            ? {
                ...base,
                status: "ready" as const,
                reviewKey: material.reviewKey,
                materialBytes: material.materialBytes,
                knowledgeTitles: [
                  ...new Set(
                    material.data.knowledge?.map((item) => item.documentTitle),
                  ),
                ],
                figureQuota: material.data.plan.figureQuota,
              }
            : { ...base, status: "blocked" as const, reason: material.status };
        });
    });
  }

  read(folder: string, batchId?: string): SectionBatchState | null {
    if (batchId !== undefined && !uuid.test(batchId)) return null;
    this.ensureRecovered(folder);
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    try {
      db.exec("BEGIN");
      return readBatch(db, batchId);
    } finally {
      db.close();
    }
  }

  /** Batches for the task center; projects that never reached the batch tables list nothing. */
  list(folder: string, projectId: string): SectionBatchTask[] {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    try {
      db.exec("BEGIN");
      if (!this.batchTablesExist(db)) return [];
      if (!staleBatchIds(db, this.activeIds(folder)).length)
        return this.summaries(db, projectId);
    } finally {
      db.close();
    }
    // Recheck under the write lock before marking a batch interrupted.
    return withProject(folder, (writer) => {
      recoverBatches(writer, this.activeIds(folder), new Date().toISOString());
      return this.summaries(writer, projectId);
    });
  }

  start(
    folder: string,
    request: StartSectionBatchRequest,
  ): StartSectionBatchResult {
    if (!validRequest(request)) return { status: "invalid_request" };
    if (request.items.length === 0) return { status: "empty" };
    this.ensureRecovered(folder);
    const prepared = withProject(folder, (db) => {
      if (activeBatchId(db)) return { status: "already_running" } as const;
      const selected = this.settings.select(request.settingsRevision);
      if (selected.status !== "ready") return selected;
      const outline = readOutlineSelectionFromDatabase(db);
      const tree = readWritingOutlineFromDatabase(db, outline);
      const leaves = new Map(
        tree.filter(({ isLeaf }) => isLeaf).map((node) => [node.id, node]),
      );
      const items: BatchItemStart[] = [];
      for (const entry of request.items) {
        const node = leaves.get(entry.chapterId);
        if (!node) return { status: "input_changed" } as const;
        if (hasRunningModelRun(db, node.id))
          return { status: "already_running" } as const;
        const material = prepareSectionModelMaterial(
          readSectionGenerationInputFromDatabase(db, node.id, {
            outline,
            tree,
          }),
        );
        if (
          material.status !== "ready" ||
          material.reviewKey !== entry.reviewKey
        )
          return { status: "input_changed" } as const;
        items.push({
          chapterId: node.id,
          number: node.number,
          title: node.title,
          reviewKey: entry.reviewKey,
        });
      }
      const createdAt = new Date().toISOString();
      const inserted = insertBatch(db, {
        id: request.batchId,
        settingsRevision: request.settingsRevision,
        concurrency: request.concurrency,
        model: selected.model.model,
        createdAt,
        items,
      });
      return inserted
        ? ({ status: "ready" } as const)
        : ({ status: "invalid_request" } as const);
    });
    if (prepared.status !== "ready") return prepared;
    this.active.set(activeKey(folder, request.batchId), {
      batchId: request.batchId,
      folder,
      paused: false,
      cancelled: false,
      inFlight: 0,
    });
    void this.pump(folder, request.batchId);
    return { status: "started" };
  }

  pause(folder: string, batchId: string): SectionBatchActionResult {
    return this.transition(folder, batchId, "running", "paused");
  }

  resume(folder: string, batchId: string): SectionBatchActionResult {
    if (!uuid.test(batchId)) return { status: "invalid_request" };
    this.ensureRecovered(folder);
    const outcome = withProject(folder, (db): ActionStatus => {
      const header = readBatchHeader(db, batchId);
      if (!header) return "not_found";
      if (header.status !== "paused" && header.status !== "interrupted")
        return "not_running";
      const active = activeBatchId(db);
      if (active && active !== batchId) return "already_running";
      return setBatchStatus(db, batchId, "running", new Date().toISOString())
        ? "ok"
        : "not_found";
    });
    if (outcome !== "ok") return { status: outcome };
    this.wake(folder, batchId);
    return { status: "ok" };
  }

  cancel(folder: string, batchId: string): SectionBatchActionResult {
    if (!uuid.test(batchId)) return { status: "invalid_request" };
    this.ensureRecovered(folder);
    const outcome = withProject(folder, (db) => {
      const header = readBatchHeader(db, batchId);
      if (!header) return { status: "not_found" as ActionStatus, runs: [] };
      if (header.status === "completed" || header.status === "cancelled")
        return { status: "not_running" as ActionStatus, runs: [] };
      const at = new Date().toISOString();
      db.prepare(
        "UPDATE section_batch_item SET status='cancelled',finished_at=? WHERE batch_id=? AND status='queued'",
      ).run(at, batchId);
      const runs = db
        .prepare(
          "SELECT chapter_id,run_id FROM section_batch_item WHERE batch_id=? AND status='running'",
        )
        .all(batchId)
        .flatMap((row) =>
          typeof row.run_id === "string"
            ? [{ chapterId: String(row.chapter_id), runId: String(row.run_id) }]
            : [],
        );
      setBatchStatus(db, batchId, "cancelled", at);
      return { status: "ok" as ActionStatus, runs };
    });
    if (outcome.status !== "ok") return { status: outcome.status };
    const state = this.active.get(activeKey(folder, batchId));
    if (state) {
      state.cancelled = true;
      if (state.inFlight === 0) this.active.delete(activeKey(folder, batchId));
    }
    for (const { chapterId, runId } of outcome.runs)
      this.models.cancel(folder, chapterId, runId);
    return { status: "ok" };
  }

  retry(
    folder: string,
    batchId: string,
    chapterId: string,
  ): SectionBatchActionResult {
    if (!uuid.test(batchId) || !validChapter(chapterId))
      return { status: "invalid_request" };
    this.ensureRecovered(folder);
    const outcome = withProject(folder, (db): ActionStatus => {
      const header = readBatchHeader(db, batchId);
      if (!header) return "not_found";
      const item = readBatchItem(db, batchId, chapterId);
      if (!item) return "not_found";
      if (
        item.status === "queued" ||
        item.status === "running" ||
        item.status === "completed"
      )
        return "not_retryable";
      const active = activeBatchId(db);
      if (active && active !== batchId) return "already_running";
      const selected = this.settings.select(header.settingsRevision);
      if (selected.status !== "ready") return selected.status;
      const outline = readOutlineSelectionFromDatabase(db);
      const tree = readWritingOutlineFromDatabase(db, outline);
      const node = tree.find((entry) => entry.id === chapterId && entry.isLeaf);
      if (!node || hasRunningModelRun(db, chapterId)) return "input_changed";
      const material = prepareSectionModelMaterial(
        readSectionGenerationInputFromDatabase(db, node.id, { outline, tree }),
      );
      if (material.status !== "ready" || material.reviewKey !== item.reviewKey)
        return "input_changed";
      if (!requeueBatchItem(db, batchId, chapterId)) return "not_retryable";
      return setBatchStatus(db, batchId, "running", new Date().toISOString())
        ? "ok"
        : "not_found";
    });
    if (outcome !== "ok") return { status: outcome };
    this.wake(folder, batchId);
    return { status: "ok" };
  }

  private transition(
    folder: string,
    batchId: string,
    from: SectionBatchState["status"],
    to: SectionBatchState["status"],
  ): SectionBatchActionResult {
    if (!uuid.test(batchId)) return { status: "invalid_request" };
    this.ensureRecovered(folder);
    const outcome = withProject(folder, (db): ActionStatus => {
      const header = readBatchHeader(db, batchId);
      if (!header) return "not_found";
      if (header.status !== from) return "not_running";
      return setBatchStatus(db, batchId, to, new Date().toISOString())
        ? "ok"
        : "not_found";
    });
    if (outcome !== "ok") return { status: outcome };
    const state = this.active.get(activeKey(folder, batchId));
    if (state) state.paused = to === "paused";
    return { status: "ok" };
  }

  private wake(folder: string, batchId: string) {
    const state = this.active.get(activeKey(folder, batchId));
    if (state) {
      state.paused = false;
      state.cancelled = false;
    } else
      this.active.set(activeKey(folder, batchId), {
        batchId,
        folder,
        paused: false,
        cancelled: false,
        inFlight: 0,
      });
    void this.pump(folder, batchId);
  }

  private ensureRecovered(folder: string) {
    if (this.recovered.has(folder)) return;
    withProject(folder, (db) =>
      recoverBatches(db, this.activeIds(folder), new Date().toISOString()),
    );
    this.recovered.add(folder);
  }

  private activeIds(folder: string): Set<string> {
    return new Set(
      Array.from(this.active.values())
        .filter((state) => state.folder === folder)
        .map((state) => state.batchId),
    );
  }

  private batchTablesExist(db: DatabaseSync): boolean {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    return (
      typeof version === "number" &&
      version >= SECTION_BATCH_SCHEMA_VERSION &&
      version <= PROJECT_SCHEMA_VERSION
    );
  }

  private summaries(db: DatabaseSync, projectId: string): SectionBatchTask[] {
    const name = db
      .prepare("SELECT name FROM project WHERE id=?")
      .get(projectId)?.name;
    if (typeof name !== "string") return [];
    return listBatchSummaries(db).map((summary) => ({
      ...summary,
      projectId,
      projectName: name,
    }));
  }

  private async pump(folder: string, batchId: string) {
    for (;;) {
      const state = this.active.get(activeKey(folder, batchId));
      if (!state || state.paused || state.cancelled) return;
      const next = withProject(folder, (db) => {
        const header = readBatchHeader(db, batchId);
        if (!header || header.status !== "running") return null;
        if (state.inFlight >= header.concurrency) return null;
        const item = nextQueuedItem(db, batchId);
        if (!item) return null;
        const runId = randomUUID();
        return startBatchItem(
          db,
          batchId,
          item.chapterId,
          runId,
          new Date().toISOString(),
        )
          ? { ...item, runId, settingsRevision: header.settingsRevision }
          : null;
      });
      if (!next) break;
      state.inFlight++;
      void this.runItem(folder, batchId, next).finally(() =>
        this.release(folder, batchId),
      );
    }
    this.settle(folder, batchId);
  }

  private async runItem(
    folder: string,
    batchId: string,
    item: {
      chapterId: string;
      reviewKey: string;
      runId: string;
      settingsRevision: string;
    },
  ) {
    let finish: BatchItemFinish;
    try {
      finish = toItemFinish(
        await this.models.generate(folder, item.chapterId, {
          runId: item.runId,
          reviewKey: item.reviewKey,
          settingsRevision: item.settingsRevision,
        }),
        new Date().toISOString(),
      );
    } catch {
      finish = { status: "interrupted", finishedAt: new Date().toISOString() };
    }
    withProject(folder, (db) =>
      finishBatchItem(db, batchId, item.chapterId, finish),
    );
  }

  private release(folder: string, batchId: string) {
    const state = this.active.get(activeKey(folder, batchId));
    if (!state) return;
    state.inFlight = Math.max(0, state.inFlight - 1);
    if (state.cancelled && state.inFlight === 0) {
      this.active.delete(activeKey(folder, batchId));
      return;
    }
    void this.pump(folder, batchId);
  }

  private settle(folder: string, batchId: string) {
    const state = this.active.get(activeKey(folder, batchId));
    if (!state || state.inFlight > 0 || state.paused || state.cancelled) return;
    const done = withProject(folder, (db) => {
      const header = readBatchHeader(db, batchId);
      if (!header || header.status !== "running") return false;
      if (nextQueuedItem(db, batchId)) return false;
      return setBatchStatus(db, batchId, "completed", new Date().toISOString());
    });
    if (done) this.active.delete(activeKey(folder, batchId));
  }
}
