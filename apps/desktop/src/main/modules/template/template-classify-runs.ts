import type {
  TemplateClassifyRun,
  TemplateClassifyRunStatus,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { hasTable } from "../../infra/db/table-columns";
import { processAlive } from "../../infra/process";
import type { ClassifySuggestion } from "./template-classify-material";

type Row = Record<string, SQLOutputValue>;

export type ClassifyRunStart = {
  id: string;
  templateId: string;
  reviewKey: string;
  workerId: string;
  workerPid: number;
  expiresAt: number;
  startedAt: string;
  model: string;
  requestJson: string;
};

export type ClassifyRunFinish = {
  status: Exclude<TemplateClassifyRunStatus, "running">;
  finishedAt: string;
  elapsedMs?: number;
  usage?: { inputTokens: number; outputTokens: number };
  failure?: TemplateClassifyRun["failure"];
  responseText?: string;
  suggestions?: ClassifySuggestion[];
  applied?: number;
};

const columns =
  "id,template_id,review_key,status,model,started_at,finished_at,elapsed_ms,input_tokens,output_tokens,failure_json,applied";

function summary(row: Row): TemplateClassifyRun {
  return {
    id: String(row.id),
    status: row.status as TemplateClassifyRunStatus,
    startedAt: String(row.started_at),
    model: String(row.model),
    ...(typeof row.finished_at === "string" && { finishedAt: row.finished_at }),
    ...(typeof row.elapsed_ms === "number" && { elapsedMs: row.elapsed_ms }),
    ...(typeof row.applied === "number" && { applied: row.applied }),
    ...(typeof row.failure_json === "string" && {
      failure: JSON.parse(row.failure_json) as TemplateClassifyRun["failure"],
    }),
  };
}

export function readClassifyRun(
  db: DatabaseSync,
  id: string,
): TemplateClassifyRun | null {
  if (!hasTable(db, "template_classify_run")) return null;
  const row = db
    .prepare(`SELECT ${columns} FROM template_classify_run WHERE id=?`)
    .get(id);
  return row ? summary(row) : null;
}

/** 任务中心与模式切换按终态判断是否需要等待，这里给出全部运行记录。 */
export function listClassifyRuns(db: DatabaseSync): TemplateClassifyRun[] {
  if (!hasTable(db, "template_classify_run")) return [];
  return (
    db
      .prepare(
        `SELECT ${columns} FROM template_classify_run ORDER BY sequence DESC`,
      )
      .all() as Row[]
  ).map(summary);
}

export function latestClassifyRun(
  db: DatabaseSync,
): TemplateClassifyRun | null {
  if (!hasTable(db, "template_classify_run")) return null;
  const row = db
    .prepare(
      `SELECT ${columns} FROM template_classify_run
       WHERE template_id=(SELECT id FROM template ORDER BY version DESC LIMIT 1) ORDER BY sequence DESC LIMIT 1`,
    )
    .get();
  return row ? summary(row) : null;
}

/** 最近一次成功分类及其材料指纹；指纹不同说明依据已变。 */
export function latestCompletedClassifyRun(db: DatabaseSync) {
  if (!hasTable(db, "template_classify_run")) return null;
  const row = db
    .prepare(
      `SELECT review_key,model,finished_at FROM template_classify_run
       WHERE status='completed' AND template_id=(SELECT id FROM template ORDER BY version DESC LIMIT 1) ORDER BY sequence DESC LIMIT 1`,
    )
    .get();
  return row
    ? {
        reviewKey: String(row.review_key),
        model: String(row.model),
        finishedAt: String(row.finished_at),
      }
    : null;
}

/** 登记运行；同一时刻只允许一个 running，冲突时返回 false。 */
export function insertClassifyRun(
  db: DatabaseSync,
  run: ClassifyRunStart,
): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO template_classify_run
         (id,template_id,review_key,worker_id,worker_pid,expires_at,status,model,request_json,started_at)
         VALUES(?,?,?,?,?,?,'running',?,?,?)`,
      )
      .run(
        run.id,
        run.templateId,
        run.reviewKey,
        run.workerId,
        run.workerPid,
        run.expiresAt,
        run.model,
        run.requestJson,
        run.startedAt,
      ).changes === 1
  );
}

export function finishClassifyRun(
  db: DatabaseSync,
  id: string,
  workerId: string,
  result: ClassifyRunFinish,
): boolean {
  const updated = db
    .prepare(
      `UPDATE template_classify_run
       SET status=?,finished_at=?,elapsed_ms=?,input_tokens=?,output_tokens=?,
           failure_json=?,response_text=?,applied=?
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
      result.applied ?? null,
      id,
      workerId,
    );
  if (updated.changes === 1)
    db.prepare("UPDATE project SET updated_at=?").run(result.finishedAt);
  return updated.changes === 1;
}

function abandoned(db: DatabaseSync, workerId: string, now: number) {
  if (!hasTable(db, "template_classify_run")) return [];
  return db
    .prepare(
      "SELECT id,worker_id,worker_pid,expires_at FROM template_classify_run WHERE status='running'",
    )
    .all()
    .filter(
      (row) =>
        Number(row.expires_at) <= now ||
        (row.worker_id !== workerId && !processAlive(Number(row.worker_pid))),
    );
}

/** 进程退出留下的孤儿请求只标中断，不重发计费请求。 */
export function interruptAbandonedClassifyRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
): void {
  for (const row of abandoned(db, workerId, now))
    finishClassifyRun(db, String(row.id), String(row.worker_id), {
      finishedAt: new Date(now).toISOString(),
      status: "interrupted",
    });
}

/** 在写锁内判断是否还有孤儿请求，避免把仍在运行的请求误记中断。 */
export function hasAbandonedClassifyRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
): boolean {
  return abandoned(db, workerId, now).length > 0;
}

export function interruptRunningClassifyRuns(
  db: DatabaseSync,
  at: string,
): number {
  if (!hasTable(db, "template_classify_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE template_classify_run SET status='interrupted',finished_at=? WHERE status='running'",
      )
      .run(at).changes,
  );
}
