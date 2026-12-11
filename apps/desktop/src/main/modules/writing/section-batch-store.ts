import type {
  SectionBatchBlocker,
  SectionBatchItem,
  SectionBatchItemStatus,
  SectionBatchState,
  SectionBatchStatus,
  SectionBatchTask,
  SectionModelRunFailure,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { hasColumn } from "../../infra/db/table-columns";

type Row = Record<string, SQLOutputValue>;

export type BatchSummary = Omit<SectionBatchTask, "projectId" | "projectName">;

export type BatchItemStart = {
  chapterId: string;
  number: string;
  title: string;
  reviewKey: string;
};

export type BatchStart = {
  id: string;
  settingsRevision: string;
  concurrency: number;
  model: string;
  createdAt: string;
  items: BatchItemStart[];
};

export type BatchItemFinish = {
  status: Exclude<SectionBatchItemStatus, "queued" | "running">;
  finishedAt: string;
  runId?: string;
  reason?: SectionBatchBlocker;
  failure?: SectionModelRunFailure;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  model?: string;
};

const itemColumns =
  "chapter_id,chapter_number,chapter_title,status,attempts,run_id,reason,failure_json,started_at,finished_at,elapsed_ms,input_tokens,output_tokens,model";

function item(row: Row): SectionBatchItem {
  return {
    chapterId: String(row.chapter_id),
    number: String(row.chapter_number),
    title: String(row.chapter_title),
    status: row.status as SectionBatchItemStatus,
    attempts: Number(row.attempts),
    ...(typeof row.run_id === "string" && { runId: row.run_id }),
    ...(typeof row.reason === "string" && {
      reason: row.reason as SectionBatchBlocker,
    }),
    ...(typeof row.failure_json === "string" && {
      failure: JSON.parse(row.failure_json) as SectionModelRunFailure,
    }),
    ...(typeof row.started_at === "string" && { startedAt: row.started_at }),
    ...(typeof row.finished_at === "string" && { finishedAt: row.finished_at }),
    ...(typeof row.elapsed_ms === "number" && { elapsedMs: row.elapsed_ms }),
    ...(typeof row.input_tokens === "number" && {
      inputTokens: row.input_tokens,
    }),
    ...(typeof row.output_tokens === "number" && {
      outputTokens: row.output_tokens,
    }),
    ...(typeof row.model === "string" && { model: row.model }),
  };
}

function touch(db: DatabaseSync, at: string) {
  db.prepare("UPDATE project SET updated_at=?").run(at);
}

/** The caller uses an immediate transaction so the approved items and the batch agree. */
export function insertBatch(db: DatabaseSync, batch: BatchStart): boolean {
  const inserted = db
    .prepare(
      `INSERT OR IGNORE INTO section_batch
       (id,settings_revision,concurrency,status,model,created_at,updated_at)
       VALUES(?,?,?,'running',?,?,?)`,
    )
    .run(
      batch.id,
      batch.settingsRevision,
      batch.concurrency,
      batch.model,
      batch.createdAt,
      batch.createdAt,
    );
  if (inserted.changes !== 1) return false;
  const insert = db.prepare(
    `INSERT INTO section_batch_item
     (batch_id,position,chapter_id,chapter_number,chapter_title,review_key,status)
     VALUES(?,?,?,?,?,?,'queued')`,
  );
  batch.items.forEach((entry, position) =>
    insert.run(
      batch.id,
      position,
      entry.chapterId,
      entry.number,
      entry.title,
      entry.reviewKey,
    ),
  );
  touch(db, batch.createdAt);
  return true;
}

export function readBatchHeader(
  db: DatabaseSync,
  id: string,
): {
  status: SectionBatchStatus;
  concurrency: number;
  settingsRevision: string;
} | null {
  const row = db
    .prepare(
      "SELECT status,concurrency,settings_revision FROM section_batch WHERE id=?",
    )
    .get(id);
  return row
    ? {
        status: row.status as SectionBatchStatus,
        concurrency: Number(row.concurrency),
        settingsRevision: String(row.settings_revision),
      }
    : null;
}

const batchColumns =
  "id,status,concurrency,settings_revision,model,created_at,updated_at";

function state(db: DatabaseSync, row: Row): SectionBatchState {
  const items = db
    .prepare(
      `SELECT ${itemColumns} FROM section_batch_item WHERE batch_id=? ORDER BY position`,
    )
    .all(String(row.id));
  return {
    id: String(row.id),
    status: row.status as SectionBatchStatus,
    concurrency: Number(row.concurrency),
    settingsRevision: String(row.settings_revision),
    model: String(row.model),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    items: items.map(item),
  };
}

export function readBatch(
  db: DatabaseSync,
  id?: string,
): SectionBatchState | null {
  const row = id
    ? db.prepare(`SELECT ${batchColumns} FROM section_batch WHERE id=?`).get(id)
    : db
        .prepare(
          `SELECT ${batchColumns} FROM section_batch ORDER BY sequence DESC LIMIT 1`,
        )
        .get();
  return row ? state(db, row) : null;
}

/** Active batches plus the most recent finished ones, without their items. */
export function listBatchSummaries(db: DatabaseSync): BatchSummary[] {
  const dismissed = hasColumn(db, "section_batch", "dismissed_at");
  return db
    .prepare(
      `WITH visible AS (
       SELECT sequence FROM section_batch WHERE status IN ('running','paused')
       UNION SELECT sequence FROM (SELECT sequence FROM section_batch WHERE status NOT IN ('running','paused') ORDER BY sequence DESC LIMIT 20)
     )
     SELECT b.id,b.status,b.concurrency,b.model,b.created_at,b.updated_at,
            ${dismissed ? "b.dismissed_at," : ""}
            count(i.chapter_id) AS total,
            coalesce(sum(i.status NOT IN ('queued','running')),0) AS finished,
            coalesce(sum(i.attempts),0) AS attempts
     FROM section_batch b JOIN section_batch_item i ON i.batch_id=b.id
     WHERE b.sequence IN (SELECT sequence FROM visible)
     GROUP BY b.sequence ORDER BY b.sequence DESC`,
    )
    .all()
    .map((row) => ({
      id: String(row.id),
      status: row.status as SectionBatchStatus,
      concurrency: Number(row.concurrency),
      model: String(row.model),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      total: Number(row.total),
      finished: Number(row.finished),
      attempts: Number(row.attempts),
      ...(typeof row.dismissed_at === "string" && {
        dismissedAt: row.dismissed_at,
      }),
    }));
}

/** 把全部小节都已成功的批次从任务列表清理掉；记录本身保留。 */
export function dismissFinishedBatches(db: DatabaseSync, at: string): number {
  return Number(
    db
      .prepare(
        `UPDATE section_batch SET dismissed_at=?
         WHERE status='completed' AND dismissed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM section_batch_item i WHERE i.batch_id=section_batch.id AND i.status<>'completed')`,
      )
      .run(at).changes,
  );
}

export function readBatchItem(
  db: DatabaseSync,
  batchId: string,
  chapterId: string,
): { status: SectionBatchItemStatus; reviewKey: string } | null {
  const row = db
    .prepare(
      "SELECT status,review_key FROM section_batch_item WHERE batch_id=? AND chapter_id=?",
    )
    .get(batchId, chapterId);
  return row
    ? {
        status: row.status as SectionBatchItemStatus,
        reviewKey: String(row.review_key),
      }
    : null;
}

export function activeBatchId(db: DatabaseSync): string | null {
  const row = db
    .prepare(
      "SELECT id FROM section_batch WHERE status IN ('running','paused') ORDER BY sequence DESC LIMIT 1",
    )
    .get();
  return row ? String(row.id) : null;
}

export function nextQueuedItem(
  db: DatabaseSync,
  batchId: string,
): { chapterId: string; reviewKey: string } | null {
  const row = db
    .prepare(
      "SELECT chapter_id,review_key FROM section_batch_item WHERE batch_id=? AND status='queued' ORDER BY position LIMIT 1",
    )
    .get(batchId);
  return row
    ? { chapterId: String(row.chapter_id), reviewKey: String(row.review_key) }
    : null;
}

export function startBatchItem(
  db: DatabaseSync,
  batchId: string,
  chapterId: string,
  runId: string,
  startedAt: string,
): boolean {
  return (
    db
      .prepare(
        `UPDATE section_batch_item
         SET status='running',run_id=?,attempts=attempts+1,reason=NULL,failure_json=NULL,started_at=?,finished_at=NULL
         WHERE batch_id=? AND chapter_id=? AND status='queued'`,
      )
      .run(runId, startedAt, batchId, chapterId).changes === 1
  );
}

export function finishBatchItem(
  db: DatabaseSync,
  batchId: string,
  chapterId: string,
  result: BatchItemFinish,
): boolean {
  const updated = db
    .prepare(
      `UPDATE section_batch_item
       SET status=?,finished_at=?,reason=?,failure_json=?,elapsed_ms=?,input_tokens=?,output_tokens=?,model=?
       WHERE batch_id=? AND chapter_id=? AND status='running'`,
    )
    .run(
      result.status,
      result.finishedAt,
      result.reason ?? null,
      result.failure ? JSON.stringify(result.failure) : null,
      result.elapsedMs ?? null,
      result.inputTokens ?? null,
      result.outputTokens ?? null,
      result.model ?? null,
      batchId,
      chapterId,
    );
  return updated.changes === 1;
}

export function requeueBatchItem(
  db: DatabaseSync,
  batchId: string,
  chapterId: string,
): boolean {
  return (
    db
      .prepare(
        `UPDATE section_batch_item
         SET status='queued',run_id=NULL,reason=NULL,failure_json=NULL,started_at=NULL,finished_at=NULL,
             elapsed_ms=NULL,input_tokens=NULL,output_tokens=NULL,model=NULL
         WHERE batch_id=? AND chapter_id=?
           AND status IN ('failed','blocked','cancelled','interrupted')`,
      )
      .run(batchId, chapterId).changes === 1
  );
}

export function setBatchStatus(
  db: DatabaseSync,
  id: string,
  status: SectionBatchStatus,
  at: string,
): boolean {
  const updated = db
    .prepare("UPDATE section_batch SET status=?,updated_at=? WHERE id=?")
    .run(status, at, id);
  if (updated.changes === 1) touch(db, at);
  return updated.changes === 1;
}

/** Batches still marked running that no live worker in this process owns. */
export function staleBatchIds(
  db: DatabaseSync,
  activeIds: ReadonlySet<string>,
): string[] {
  return db
    .prepare(
      "SELECT id FROM section_batch WHERE status='running' OR id IN (SELECT batch_id FROM section_batch_item WHERE status='running')",
    )
    .all()
    .map((row) => String(row.id))
    .filter((id) => !activeIds.has(id));
}

/** Close batches left running by an earlier process without resending anything. */
export function recoverBatches(
  db: DatabaseSync,
  activeIds: ReadonlySet<string>,
  at: string,
): void {
  for (const id of staleBatchIds(db, activeIds)) {
    db.prepare(
      `UPDATE section_batch_item SET status='interrupted',finished_at=?
       WHERE batch_id=? AND status='running'`,
    ).run(at, id);
    db.prepare(
      `UPDATE section_batch SET status=CASE WHEN status='running' THEN 'interrupted' ELSE status END, updated_at=? WHERE id=?`,
    ).run(at, id);
    touch(db, at);
  }
}
