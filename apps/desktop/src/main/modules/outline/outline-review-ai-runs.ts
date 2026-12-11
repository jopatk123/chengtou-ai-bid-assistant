import type {
  OutlineReviewAiRunFailure,
  OutlineReviewAiRunStatus,
  OutlineReviewAiRunSummary,
  OutlineReviewAiTask,
  OutlineReviewIssue,
  WritingOutlineNode,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { OutlineReviewReplyIssue } from "../../../../../../packages/prompts/src/outline.review/v1";
import { hasTable } from "../../infra/db/table-columns";
import { outlineReviewIssueId } from "./outline-review-checks";

type Row = Record<string, SQLOutputValue>;

export type ReviewRunStart = {
  id: string;
  basisKey: string;
  workerId: string;
  workerPid: number;
  expiresAt: number;
  startedAt: string;
  model: string;
  requestJson: string;
};

export type ReviewRunFinish = {
  status: Exclude<OutlineReviewAiRunStatus, "running">;
  finishedAt: string;
  elapsedMs?: number;
  usage?: { inputTokens: number; outputTokens: number };
  failure?: OutlineReviewAiRunFailure;
  responseText?: string;
  issues?: OutlineReviewReplyIssue[];
};

const summaryColumns =
  "id,status,started_at,finished_at,model,elapsed_ms,input_tokens,output_tokens,failure_json";

function summary(row: Row): OutlineReviewAiRunSummary {
  return {
    id: String(row.id),
    status: row.status as OutlineReviewAiRunStatus,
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
      failure: JSON.parse(row.failure_json) as OutlineReviewAiRunFailure,
    }),
  };
}

export function readReviewRun(
  db: DatabaseSync,
  id: string,
): OutlineReviewAiRunSummary | null {
  if (!hasTable(db, "outline_review_ai_run")) return null;
  const row = db
    .prepare(`SELECT ${summaryColumns} FROM outline_review_ai_run WHERE id=?`)
    .get(id);
  return row ? summary(row) : null;
}

export function latestReviewRun(
  db: DatabaseSync,
): OutlineReviewAiRunSummary | null {
  if (!hasTable(db, "outline_review_ai_run")) return null;
  const row = db
    .prepare(
      `SELECT ${summaryColumns} FROM outline_review_ai_run ORDER BY sequence DESC LIMIT 1`,
    )
    .get();
  return row ? summary(row) : null;
}

/** 最近一次完成的检查及其依据；依据不同时由调用方决定是否采用。 */
export function latestCompletedReviewRun(db: DatabaseSync) {
  if (!hasTable(db, "outline_review_ai_run")) return null;
  const row = db
    .prepare(
      `SELECT basis_key,model,finished_at,issues_json FROM outline_review_ai_run
       WHERE status='completed' ORDER BY sequence DESC LIMIT 1`,
    )
    .get();
  if (!row) return null;
  return {
    basisKey: String(row.basis_key),
    model: String(row.model),
    finishedAt: String(row.finished_at),
    issues: JSON.parse(String(row.issues_json)) as OutlineReviewReplyIssue[],
  };
}

/** 对应当前依据的 AI 意见；依据变化后旧意见不再返回。 */
export function reviewIssuesForBasis(
  db: DatabaseSync,
  basisKey: string,
  nodes: ReadonlyMap<string, WritingOutlineNode>,
): OutlineReviewIssue[] {
  const completed = latestCompletedReviewRun(db);
  if (!completed || completed.basisKey !== basisKey) return [];
  return completed.issues.map((issue): OutlineReviewIssue => {
    const node = issue.nodeId ? nodes.get(issue.nodeId) : undefined;
    return {
      id: outlineReviewIssueId(issue.code, issue.nodeId ?? "", issue.message),
      checker: "ai",
      severity: issue.severity,
      code: issue.code,
      message: issue.message,
      ...(issue.proposal && { proposal: issue.proposal }),
      ...(node && { nodeId: node.id, number: node.number, title: node.title }),
      disposition: "open",
    };
  });
}

export function listReviewRuns(
  db: DatabaseSync,
  project: { id: string; name: string },
): OutlineReviewAiTask[] {
  if (!hasTable(db, "outline_review_ai_run")) return [];
  const rows = db
    .prepare(
      `WITH visible AS (
         SELECT sequence FROM outline_review_ai_run WHERE status='running'
         UNION SELECT sequence FROM (
           SELECT sequence FROM outline_review_ai_run WHERE status<>'running'
           ORDER BY sequence DESC LIMIT 100
         )
       )
       SELECT ${summaryColumns},dismissed_at FROM outline_review_ai_run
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
export function insertReviewRun(
  db: DatabaseSync,
  run: ReviewRunStart,
): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO outline_review_ai_run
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

export function finishReviewRun(
  db: DatabaseSync,
  id: string,
  workerId: string,
  result: ReviewRunFinish,
): boolean {
  const updated = db
    .prepare(
      `UPDATE outline_review_ai_run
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

export function abandonedReviewRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
) {
  if (!hasTable(db, "outline_review_ai_run")) return [];
  return db
    .prepare(
      "SELECT id,worker_id,worker_pid,expires_at FROM outline_review_ai_run WHERE status='running'",
    )
    .all()
    .filter(
      (row) =>
        Number(row.expires_at) <= now ||
        (row.worker_id !== workerId && !alive(Number(row.worker_pid))),
    );
}

/** 恢复孤儿请求而不重发计费请求：只把记录改成中断。 */
export function interruptAbandonedReviewRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
): void {
  for (const row of abandonedReviewRuns(db, workerId, now)) {
    finishReviewRun(db, String(row.id), String(row.worker_id), {
      finishedAt: new Date(now).toISOString(),
      status: "interrupted",
    });
  }
}

/** 副本没有 worker 接手：仍在运行的请求直接记为中断。 */
export function interruptRunningReviewRuns(
  db: DatabaseSync,
  at: string,
): number {
  if (!hasTable(db, "outline_review_ai_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE outline_review_ai_run SET status='interrupted',finished_at=? WHERE status='running'",
      )
      .run(at).changes,
  );
}

/** 把已成功的检查从任务列表清理掉；记录本身保留，审核意见仍可追溯。 */
export function dismissFinishedReviewRuns(
  db: DatabaseSync,
  at: string,
): number {
  if (!hasTable(db, "outline_review_ai_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE outline_review_ai_run SET dismissed_at=? WHERE status='completed' AND dismissed_at IS NULL",
      )
      .run(at).changes,
  );
}
