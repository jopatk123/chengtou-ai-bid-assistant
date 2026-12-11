import type {
  SectionModelCandidate,
  SectionModelRunFailure,
  SectionModelRunStatus,
  SectionModelRunSummary,
  SectionModelTask,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { hasColumn } from "../../infra/db/table-columns";
import type { SectionFactRef } from "./section-model-material";

type Row = Record<string, SQLOutputValue>;
export type ModelCandidateBody = Pick<
  SectionModelCandidate,
  "markdown" | "citations"
> & { html: string; facts: SectionFactRef[] };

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

export type ModelRunFinish = {
  status: Exclude<SectionModelRunStatus, "running">;
  finishedAt: string;
  elapsedMs?: number;
  usage?: { inputTokens: number; outputTokens: number };
  failure?: SectionModelRunFailure;
  responseText?: string;
  body?: ModelCandidateBody;
};

function summary(row: Row): SectionModelRunSummary {
  return {
    id: String(row.id),
    status: row.status as SectionModelRunStatus,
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
      failure: JSON.parse(row.failure_json) as SectionModelRunFailure,
    }),
  };
}

const summaryColumns =
  "id,status,started_at,finished_at,model,elapsed_ms,input_tokens,output_tokens,failure_json";

export function readModelRun(db: DatabaseSync, chapterId: string, id: string) {
  const row = db
    .prepare(
      `SELECT ${summaryColumns} FROM section_model_run WHERE chapter_id=? AND id=?`,
    )
    .get(chapterId, id);
  return row ? summary(row) : null;
}

export function latestModelRun(db: DatabaseSync, chapterId: string) {
  const row = db
    .prepare(
      `SELECT ${summaryColumns} FROM section_model_run WHERE chapter_id=? ORDER BY sequence DESC LIMIT 1`,
    )
    .get(chapterId);
  return row ? summary(row) : null;
}

export function listModelRuns(
  db: DatabaseSync,
  project: { id: string; name: string },
): SectionModelTask[] {
  const dismissed = hasColumn(db, "section_model_run", "dismissed_at");
  const rows = db
    .prepare(
      `WITH visible AS (
       SELECT sequence FROM section_model_run WHERE status='running'
       UNION SELECT sequence FROM (SELECT sequence FROM section_model_run WHERE status<>'running' ORDER BY sequence DESC LIMIT 100)
     ), recent AS (
       SELECT ${summaryColumns}${dismissed ? ",dismissed_at" : ""},chapter_id,sequence,
              CASE WHEN json_valid(request_json) THEN json_extract(request_json,'$.messages[1].content') END AS material
       FROM section_model_run WHERE sequence IN (SELECT sequence FROM visible)
     )
     SELECT *, CASE WHEN json_valid(material) THEN json_extract(material,'$.chapterTitle') END AS chapter_title
     FROM recent ORDER BY sequence DESC`,
    )
    .all();
  return rows.map((row) => ({
    ...summary(row),
    projectId: project.id,
    projectName: project.name,
    chapterId: String(row.chapter_id),
    chapterTitle:
      typeof row.chapter_title === "string"
        ? row.chapter_title
        : "技术写作小节",
    ...(typeof row.dismissed_at === "string" && {
      dismissedAt: row.dismissed_at,
    }),
  }));
}

/** 把已成功的请求从任务列表清理掉；记录本身保留，章节仍可追溯。 */
export function dismissFinishedModelRuns(db: DatabaseSync, at: string): number {
  return Number(
    db
      .prepare(
        "UPDATE section_model_run SET dismissed_at=? WHERE status='completed' AND dismissed_at IS NULL",
      )
      .run(at).changes,
  );
}

/** 副本没有 worker 接手：仍在运行的请求直接记为中断，避免副本里留下永远运行中的任务。 */
export function interruptRunningModelRuns(
  db: DatabaseSync,
  at: string,
): number {
  return Number(
    db
      .prepare(
        "UPDATE section_model_run SET status='interrupted',finished_at=? WHERE status='running'",
      )
      .run(at).changes,
  );
}

export function latestModelCandidate(db: DatabaseSync, chapterId: string) {
  const row = db
    .prepare(
      "SELECT id,input_key,plan_id,model,finished_at,body_json FROM section_model_run WHERE chapter_id=? AND status='completed' ORDER BY sequence DESC LIMIT 1",
    )
    .get(chapterId);
  if (!row) return null;
  // 记录事实引用之前生成的候选没有这一项，按没有引用事实处理。
  const body = JSON.parse(String(row.body_json)) as ModelCandidateBody;
  return {
    id: String(row.id),
    inputKey: String(row.input_key),
    planId: String(row.plan_id),
    model: String(row.model),
    savedAt: String(row.finished_at),
    body: { ...body, facts: body.facts ?? [] },
  };
}

/** Input the latest completed candidate was written for, without loading its body. */
export function latestCompletedInputKey(
  db: DatabaseSync,
  chapterId: string,
): string | null {
  const row = db
    .prepare(
      "SELECT input_key FROM section_model_run WHERE chapter_id=? AND status='completed' ORDER BY sequence DESC LIMIT 1",
    )
    .get(chapterId);
  return row ? String(row.input_key) : null;
}

export function hasRunningModelRun(
  db: DatabaseSync,
  chapterId: string,
): boolean {
  return Boolean(
    db
      .prepare(
        "SELECT 1 FROM section_model_run WHERE chapter_id=? AND status='running'",
      )
      .get(chapterId),
  );
}

/** The caller uses an immediate transaction so the reviewed input and run agree. */
export function insertModelRun(db: DatabaseSync, run: ModelRunStart): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO section_model_run
       (id,chapter_id,plan_id,input_key,request_key,worker_id,worker_pid,expires_at,status,model,request_json,started_at)
       VALUES(?,?,?,?,?,?,?,?,'running',?,?,?)`,
      )
      .run(
        run.id,
        run.chapterId,
        run.planId,
        run.inputKey,
        run.requestKey,
        run.workerId,
        run.workerPid,
        run.expiresAt,
        run.model,
        run.requestJson,
        run.startedAt,
      ).changes === 1
  );
}

export function finishModelRun(
  db: DatabaseSync,
  id: string,
  workerId: string,
  result: ModelRunFinish,
): boolean {
  const updated = db
    .prepare(
      `UPDATE section_model_run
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

export function abandonedModelRuns(
  db: DatabaseSync,
  chapterId: string | null,
  workerId: string,
  now: number,
) {
  const rows = db
    .prepare(
      "SELECT id,worker_id,worker_pid,expires_at FROM section_model_run WHERE status='running' AND (? IS NULL OR chapter_id=?)",
    )
    .all(chapterId, chapterId);
  return rows.filter(
    (row) =>
      Number(row.expires_at) <= now ||
      (row.worker_id !== workerId && !alive(Number(row.worker_pid))),
  );
}

/** Recover orphaned calls without resending billed requests. */
export function interruptAbandonedModelRuns(
  db: DatabaseSync,
  chapterId: string | null,
  workerId: string,
  now: number,
): void {
  for (const row of abandonedModelRuns(db, chapterId, workerId, now)) {
    finishModelRun(db, String(row.id), String(row.worker_id), {
      finishedAt: new Date(now).toISOString(),
      status: "interrupted",
    });
  }
}
