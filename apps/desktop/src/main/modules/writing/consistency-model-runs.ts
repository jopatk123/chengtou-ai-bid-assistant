import type {
  ConsistencyIssue,
  ConsistencyModelRunFailure,
  ConsistencyModelRunStatus,
  ConsistencyModelRunSummary,
  ConsistencyModelTask,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { hasTable } from "../../infra/db/table-columns";

type Row = Record<string, SQLOutputValue>;

export type ConsistencyRunStart = {
  id: string;
  basisKey: string;
  workerId: string;
  workerPid: number;
  expiresAt: number;
  startedAt: string;
  model: string;
  requestJson: string;
};

export type ConsistencyRunFinish = {
  status: Exclude<ConsistencyModelRunStatus, "running">;
  finishedAt: string;
  elapsedMs?: number;
  usage?: { inputTokens: number; outputTokens: number };
  failure?: ConsistencyModelRunFailure;
  responseText?: string;
  issues?: ConsistencyIssue[];
};

const summaryColumns =
  "id,status,started_at,finished_at,model,elapsed_ms,input_tokens,output_tokens,failure_json";

function summary(row: Row): ConsistencyModelRunSummary {
  return {
    id: String(row.id),
    status: row.status as ConsistencyModelRunStatus,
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
      failure: JSON.parse(row.failure_json) as ConsistencyModelRunFailure,
    }),
  };
}

export function readConsistencyRun(
  db: DatabaseSync,
  id: string,
): ConsistencyModelRunSummary | null {
  if (!hasTable(db, "consistency_model_run")) return null;
  const row = db
    .prepare(`SELECT ${summaryColumns} FROM consistency_model_run WHERE id=?`)
    .get(id);
  return row ? summary(row) : null;
}

export function latestConsistencyRun(
  db: DatabaseSync,
): ConsistencyModelRunSummary | null {
  if (!hasTable(db, "consistency_model_run")) return null;
  const row = db
    .prepare(
      `SELECT ${summaryColumns} FROM consistency_model_run ORDER BY sequence DESC LIMIT 1`,
    )
    .get();
  return row ? summary(row) : null;
}

/** 最近一次完成的核对及其依据；依据不同时由调用方决定是否展示。 */
export function latestCompletedConsistencyRun(db: DatabaseSync) {
  if (!hasTable(db, "consistency_model_run")) return null;
  const row = db
    .prepare(
      `SELECT id,basis_key,model,finished_at,issues_json FROM consistency_model_run
       WHERE status='completed' ORDER BY sequence DESC LIMIT 1`,
    )
    .get();
  if (!row) return null;
  return {
    id: String(row.id),
    basisKey: String(row.basis_key),
    model: String(row.model),
    finishedAt: String(row.finished_at),
    issues: JSON.parse(String(row.issues_json)) as ConsistencyIssue[],
  };
}

export function listConsistencyRuns(
  db: DatabaseSync,
  project: { id: string; name: string },
): ConsistencyModelTask[] {
  if (!hasTable(db, "consistency_model_run")) return [];
  const rows = db
    .prepare(
      `WITH visible AS (
         SELECT sequence FROM consistency_model_run WHERE status='running'
         UNION SELECT sequence FROM (
           SELECT sequence FROM consistency_model_run WHERE status<>'running'
           ORDER BY sequence DESC LIMIT 100
         )
       )
       SELECT ${summaryColumns},dismissed_at FROM consistency_model_run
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
export function insertConsistencyRun(
  db: DatabaseSync,
  run: ConsistencyRunStart,
): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO consistency_model_run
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

export function finishConsistencyRun(
  db: DatabaseSync,
  id: string,
  workerId: string,
  result: ConsistencyRunFinish,
): boolean {
  const updated = db
    .prepare(
      `UPDATE consistency_model_run
       SET status=?,finished_at=?,elapsed_ms=?,input_tokens=?,output_tokens=?,
           failure_json=?,response_text=?,issues_json=?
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
      result.issues ? JSON.stringify(result.issues) : null,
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

export function abandonedConsistencyRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
) {
  if (!hasTable(db, "consistency_model_run")) return [];
  return db
    .prepare(
      "SELECT id,worker_id,worker_pid,expires_at FROM consistency_model_run WHERE status='running'",
    )
    .all()
    .filter(
      (row) =>
        Number(row.expires_at) <= now ||
        (row.worker_id !== workerId && !alive(Number(row.worker_pid))),
    );
}

/** 恢复孤儿请求而不重发计费请求：只把记录改成中断。 */
export function interruptAbandonedConsistencyRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
): void {
  for (const row of abandonedConsistencyRuns(db, workerId, now)) {
    finishConsistencyRun(db, String(row.id), String(row.worker_id), {
      finishedAt: new Date(now).toISOString(),
      status: "interrupted",
    });
  }
}

/** 副本没有 worker 接手：仍在运行的请求直接记为中断。 */
export function interruptRunningConsistencyRuns(
  db: DatabaseSync,
  at: string,
): number {
  if (!hasTable(db, "consistency_model_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE consistency_model_run SET status='interrupted',finished_at=? WHERE status='running'",
      )
      .run(at).changes,
  );
}

/** 把已成功的核对从任务列表清理掉；记录本身保留，结果仍可追溯。 */
export function dismissFinishedConsistencyRuns(
  db: DatabaseSync,
  at: string,
): number {
  if (!hasTable(db, "consistency_model_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE consistency_model_run SET dismissed_at=? WHERE status='completed' AND dismissed_at IS NULL",
      )
      .run(at).changes,
  );
}
