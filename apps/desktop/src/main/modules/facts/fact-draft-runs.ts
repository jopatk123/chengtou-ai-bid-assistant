import type {
  FactDraftCandidateGroup,
  FactDraftRunFailure,
  FactDraftRunStatus,
  FactDraftRunSummary,
  FactDraftTask,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { hasTable } from "../../infra/db/table-columns";

type Row = Record<string, SQLOutputValue>;

export type DraftRunStart = {
  id: string;
  basisKey: string;
  workerId: string;
  workerPid: number;
  expiresAt: number;
  startedAt: string;
  model: string;
  requestJson: string;
};

export type DraftRunFinish = {
  status: Exclude<FactDraftRunStatus, "running">;
  finishedAt: string;
  elapsedMs?: number;
  usage?: { inputTokens: number; outputTokens: number };
  failure?: FactDraftRunFailure;
  responseText?: string;
  groups?: FactDraftCandidateGroup[];
};

const summaryColumns =
  "id,status,started_at,finished_at,model,elapsed_ms,input_tokens,output_tokens,failure_json";

function summary(row: Row): FactDraftRunSummary {
  return {
    id: String(row.id),
    status: row.status as FactDraftRunStatus,
    startedAt: String(row.started_at),
    model: String(row.model),
    ...(typeof row.finished_at === "string" && { finishedAt: row.finished_at }),
    ...(typeof row.elapsed_ms === "number" && { elapsedMs: row.elapsed_ms }),
    ...(typeof row.input_tokens === "number" && {
      inputTokens: row.input_tokens,
    }),
    ...(typeof row.output_tokens === "number" && {
      outputTokens: row.output_tokens,
    }),
    ...(typeof row.failure_json === "string" && {
      failure: JSON.parse(row.failure_json) as FactDraftRunFailure,
    }),
  };
}

export function readDraftRun(
  db: DatabaseSync,
  id: string,
): FactDraftRunSummary | null {
  if (!hasTable(db, "fact_draft_run")) return null;
  const row = db
    .prepare(`SELECT ${summaryColumns} FROM fact_draft_run WHERE id=?`)
    .get(id);
  return row ? summary(row) : null;
}

export function latestDraftRun(db: DatabaseSync): FactDraftRunSummary | null {
  if (!hasTable(db, "fact_draft_run")) return null;
  const row = db
    .prepare(
      `SELECT ${summaryColumns} FROM fact_draft_run ORDER BY sequence DESC LIMIT 1`,
    )
    .get();
  return row ? summary(row) : null;
}

/** 最近一次完成的起草及其依据；依据不同时由调用方决定是否采用。 */
export function latestCompletedDraftRun(db: DatabaseSync) {
  if (!hasTable(db, "fact_draft_run")) return null;
  const row = db
    .prepare(
      `SELECT id,basis_key,model,finished_at,candidates_json FROM fact_draft_run
       WHERE status='completed' ORDER BY sequence DESC LIMIT 1`,
    )
    .get();
  if (!row) return null;
  return {
    id: String(row.id),
    basisKey: String(row.basis_key),
    model: String(row.model),
    finishedAt: String(row.finished_at),
    groups: JSON.parse(
      String(row.candidates_json),
    ) as FactDraftCandidateGroup[],
  };
}

/** 指定编号的已完成起草；采用候选时按编号取回，依据由调用方复核。 */
export function readCompletedDraftRun(db: DatabaseSync, id: string) {
  if (!hasTable(db, "fact_draft_run")) return null;
  const row = db
    .prepare(
      `SELECT basis_key,candidates_json FROM fact_draft_run WHERE id=? AND status='completed'`,
    )
    .get(id);
  if (!row) return null;
  return {
    basisKey: String(row.basis_key),
    groups: JSON.parse(
      String(row.candidates_json),
    ) as FactDraftCandidateGroup[],
  };
}

export function listDraftRuns(
  db: DatabaseSync,
  project: { id: string; name: string },
): FactDraftTask[] {
  if (!hasTable(db, "fact_draft_run")) return [];
  const rows = db
    .prepare(
      `WITH visible AS (
         SELECT sequence FROM fact_draft_run WHERE status='running'
         UNION SELECT sequence FROM (
           SELECT sequence FROM fact_draft_run WHERE status<>'running'
           ORDER BY sequence DESC LIMIT 100
         )
       )
       SELECT ${summaryColumns},dismissed_at FROM fact_draft_run
       WHERE sequence IN (SELECT sequence FROM visible)
       ORDER BY sequence DESC`,
    )
    .all();
  return rows.map((row) => ({
    ...summary(row),
    projectId: project.id,
    projectName: project.name,
    ...(typeof row.dismissed_at === "string" && {
      dismissedAt: row.dismissed_at,
    }),
  }));
}

/** 调用方在同一写事务内准备材料并登记，二者不会出现不一致的运行记录。 */
export function insertDraftRun(db: DatabaseSync, run: DraftRunStart): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO fact_draft_run
         (id,basis_key,worker_id,worker_pid,expires_at,status,model,request_json,started_at)
         VALUES(?,?,?,?,?,'running',?,?,?)`,
      )
      .run(
        run.id,
        run.basisKey,
        run.workerId,
        run.workerPid,
        run.expiresAt,
        run.model,
        run.requestJson,
        run.startedAt,
      ).changes === 1
  );
}

export function finishDraftRun(
  db: DatabaseSync,
  id: string,
  workerId: string,
  result: DraftRunFinish,
): boolean {
  const updated = db
    .prepare(
      `UPDATE fact_draft_run
       SET status=?,finished_at=?,elapsed_ms=?,input_tokens=?,output_tokens=?,
           failure_json=?,response_text=?,candidates_json=?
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
      result.groups ? JSON.stringify(result.groups) : null,
      id,
      workerId,
    );
  if (updated.changes === 1)
    db.prepare("UPDATE project SET updated_at=?").run(result.finishedAt);
  return updated.changes === 1;
}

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

export function abandonedDraftRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
) {
  if (!hasTable(db, "fact_draft_run")) return [];
  return db
    .prepare(
      "SELECT id,worker_id,worker_pid,expires_at FROM fact_draft_run WHERE status='running'",
    )
    .all()
    .filter(
      (row) =>
        Number(row.expires_at) <= now ||
        (row.worker_id !== workerId && !alive(Number(row.worker_pid))),
    );
}

/** 恢复孤儿请求而不重发计费请求：只把记录改成中断。 */
export function interruptAbandonedDraftRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
): void {
  for (const row of abandonedDraftRuns(db, workerId, now)) {
    finishDraftRun(db, String(row.id), String(row.worker_id), {
      finishedAt: new Date(now).toISOString(),
      status: "interrupted",
    });
  }
}

/** 副本没有 worker 接手：仍在运行的请求直接记为中断。 */
export function interruptRunningDraftRuns(
  db: DatabaseSync,
  at: string,
): number {
  if (!hasTable(db, "fact_draft_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE fact_draft_run SET status='interrupted',finished_at=? WHERE status='running'",
      )
      .run(at).changes,
  );
}

/** 把已成功的起草从任务列表清理掉；记录本身保留，候选仍可追溯。 */
export function dismissFinishedDraftRuns(db: DatabaseSync, at: string): number {
  if (!hasTable(db, "fact_draft_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE fact_draft_run SET dismissed_at=? WHERE status='completed' AND dismissed_at IS NULL",
      )
      .run(at).changes,
  );
}
