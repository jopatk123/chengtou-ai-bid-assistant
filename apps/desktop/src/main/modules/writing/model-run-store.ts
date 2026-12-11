import type {
  SectionModelRunStatus,
  ServicePeriodFact,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { hasColumn } from "../../infra/db/table-columns";
import type { SectionFactRef } from "./section-model-material";

type Row = Record<string, SQLOutputValue>;

/**
 * 单节写作与字数调整共用同一套运行记录结构，这里按表名给出共用的生命周期查询。
 * 表名和附加列只取本仓库的字面量；读取和写入由各表自己拼，因为列不完全相同。
 */
export type ModelRunTable = "section_model_run" | "section_length_run";

export type ModelCandidateBody = {
  html: string;
  markdown: string;
  citations: { id: string; source: ServicePeriodFact["source"] }[];
  facts: SectionFactRef[];
};

export type ModelRunStart = {
  id: string;
  chapterId: string;
  planId: string;
  inputKey: string;
  requestKey: string;
  workerId: string;
  workerPid: number;
  expiresAt: number;
  startedAt: string;
  model: string;
  requestJson: string;
};

export type ModelRunFinish<F> = {
  status: Exclude<SectionModelRunStatus, "running">;
  finishedAt: string;
  elapsedMs?: number;
  usage?: { inputTokens: number; outputTokens: number };
  failure?: F;
  responseText?: string;
  body?: ModelCandidateBody;
};

export type ModelRunSummary<F> = {
  id: string;
  status: SectionModelRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  failure?: F;
};

const summaryColumns =
  "id,status,started_at,finished_at,model,elapsed_ms,input_tokens,output_tokens,failure_json";

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(
      error instanceof Error &&
      "code" in error &&
      error.code === "ESRCH"
    );
  }
}

export function createModelRunStore<F>(
  table: ModelRunTable,
  extraColumns = "",
) {
  const columns = summaryColumns + (extraColumns ? "," + extraColumns : "");

  function summary(row: Row): ModelRunSummary<F> {
    return {
      id: String(row.id),
      status: row.status as SectionModelRunStatus,
      startedAt: String(row.started_at),
      model: String(row.model),
      ...(typeof row.finished_at === "string" && {
        finishedAt: row.finished_at,
      }),
      ...(typeof row.elapsed_ms === "number" && { elapsedMs: row.elapsed_ms }),
      ...(typeof row.input_tokens === "number" && {
        inputTokens: row.input_tokens,
      }),
      ...(typeof row.output_tokens === "number" && {
        outputTokens: row.output_tokens,
      }),
      ...(typeof row.failure_json === "string" && {
        failure: JSON.parse(row.failure_json) as F,
      }),
    };
  }

  function readRow(db: DatabaseSync, chapterId: string, id: string) {
    return db
      .prepare(`SELECT ${columns} FROM ${table} WHERE chapter_id=? AND id=?`)
      .get(chapterId, id) as Row | undefined;
  }

  function latestRow(db: DatabaseSync, chapterId: string) {
    return db
      .prepare(
        `SELECT ${columns} FROM ${table} WHERE chapter_id=? ORDER BY sequence DESC LIMIT 1`,
      )
      .get(chapterId) as Row | undefined;
  }

  /** 运行中的记录全部保留，其余按时间保留最近 100 条；附上材料里的小节标题。 */
  function recentRows(db: DatabaseSync): Row[] {
    const dismissed = hasColumn(db, table, "dismissed_at");
    return db
      .prepare(
        `WITH visible AS (
         SELECT sequence FROM ${table} WHERE status='running'
         UNION SELECT sequence FROM (SELECT sequence FROM ${table} WHERE status<>'running' ORDER BY sequence DESC LIMIT 100)
       ), recent AS (
         SELECT ${columns}${dismissed ? ",dismissed_at" : ""},chapter_id,sequence,
                CASE WHEN json_valid(request_json) THEN json_extract(request_json,'$.messages[1].content') END AS material
         FROM ${table} WHERE sequence IN (SELECT sequence FROM visible)
       )
       SELECT *, CASE WHEN json_valid(material) THEN json_extract(material,'$.chapterTitle') END AS chapter_title
       FROM recent ORDER BY sequence DESC`,
      )
      .all() as Row[];
  }

  /** Input the latest completed candidate was written for, without loading its body. */
  function latestCompletedInputKey(
    db: DatabaseSync,
    chapterId: string,
  ): string | null {
    const row = db
      .prepare(
        `SELECT input_key FROM ${table} WHERE chapter_id=? AND status='completed' ORDER BY sequence DESC LIMIT 1`,
      )
      .get(chapterId);
    return row ? String(row.input_key) : null;
  }

  function hasRunning(db: DatabaseSync, chapterId: string): boolean {
    return Boolean(
      db
        .prepare(
          `SELECT 1 FROM ${table} WHERE chapter_id=? AND status='running'`,
        )
        .get(chapterId),
    );
  }

  function finish(
    db: DatabaseSync,
    id: string,
    workerId: string,
    result: ModelRunFinish<F>,
  ): boolean {
    const updated = db
      .prepare(
        `UPDATE ${table}
         SET status=?,finished_at=?,elapsed_ms=?,input_tokens=?,output_tokens=?,failure_json=?,response_text=?,body_json=?
         WHERE id=? AND worker_id=? AND status='running'`,
      )
      .run(
        result.status,
        result.finishedAt,
        result.elapsedMs ?? null,
        result.usage?.inputTokens ?? null,
        result.usage?.outputTokens ?? null,
        result.failure ? JSON.stringify(result.failure) : null,
        result.responseText ?? null,
        result.body ? JSON.stringify(result.body) : null,
        id,
        workerId,
      );
    if (updated.changes === 1)
      db.prepare("UPDATE project SET updated_at=?").run(result.finishedAt);
    return updated.changes === 1;
  }

  function abandoned(
    db: DatabaseSync,
    chapterId: string | null,
    workerId: string,
    now: number,
  ) {
    const rows = db
      .prepare(
        `SELECT id,worker_id,worker_pid,expires_at FROM ${table} WHERE status='running' AND (? IS NULL OR chapter_id=?)`,
      )
      .all(chapterId, chapterId);
    return rows.filter(
      (row) =>
        Number(row.expires_at) <= now ||
        (row.worker_id !== workerId && !alive(Number(row.worker_pid))),
    );
  }

  /** Recover orphaned calls without resending billed requests. */
  function interruptAbandoned(
    db: DatabaseSync,
    chapterId: string | null,
    workerId: string,
    now: number,
  ): void {
    for (const row of abandoned(db, chapterId, workerId, now)) {
      finish(db, String(row.id), String(row.worker_id), {
        finishedAt: new Date(now).toISOString(),
        status: "interrupted",
      });
    }
  }

  /** 把已成功的请求从任务列表清理掉；记录本身保留，章节仍可追溯。 */
  function dismissFinished(db: DatabaseSync, at: string): number {
    return Number(
      db
        .prepare(
          `UPDATE ${table} SET dismissed_at=? WHERE status='completed' AND dismissed_at IS NULL`,
        )
        .run(at).changes,
    );
  }

  /** 副本没有 worker 接手：仍在运行的请求直接记为中断，避免副本里留下永远运行中的任务。 */
  function interruptRunning(db: DatabaseSync, at: string): number {
    return Number(
      db
        .prepare(
          `UPDATE ${table} SET status='interrupted',finished_at=? WHERE status='running'`,
        )
        .run(at).changes,
    );
  }

  return {
    summary,
    readRow,
    latestRow,
    recentRows,
    latestCompletedInputKey,
    hasRunning,
    finish,
    abandoned,
    interruptAbandoned,
    dismissFinished,
    interruptRunning,
  };
}
