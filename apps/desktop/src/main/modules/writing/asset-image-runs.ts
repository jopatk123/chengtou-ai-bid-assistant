import type {
  AssetImageRunStatus,
  AssetImageRunSummary,
  AssetImageTask,
  ImageGenerationFailure,
} from "@chengtou/contracts";
import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import { hasTable } from "../../infra/db/table-columns";
import { processAlive } from "../../infra/process";

type Row = Record<string, SQLOutputValue>;

export type AssetImageRunStart = {
  id: string;
  assetId: string;
  workerId: string;
  workerPid: number;
  expiresAt: number;
  startedAt: string;
  model: string;
  size: string;
  prompt: string;
};

export type AssetImageRunOutput = NonNullable<AssetImageRunSummary["output"]>;

export type AssetImageRunFinish = {
  status: Exclude<AssetImageRunStatus, "running">;
  finishedAt: string;
  elapsedMs?: number;
  usage?: { inputTokens: number; outputTokens: number };
  failure?: ImageGenerationFailure;
  output?: AssetImageRunOutput;
};

const summaryColumns =
  "r.id,r.asset_id,r.status,r.started_at,r.finished_at,r.model,r.size,r.elapsed_ms,r.input_tokens,r.output_tokens,r.failure_json,r.output_json";

function summary(row: Row): AssetImageRunSummary {
  return {
    id: String(row.id),
    assetId: String(row.asset_id),
    status: row.status as AssetImageRunStatus,
    startedAt: String(row.started_at),
    model: String(row.model),
    size: String(row.size),
    ...(typeof row.finished_at === "string" && { finishedAt: row.finished_at }),
    ...(typeof row.elapsed_ms === "number" && { elapsedMs: row.elapsed_ms }),
    ...(typeof row.input_tokens === "number" && {
      inputTokens: row.input_tokens,
    }),
    ...(typeof row.output_tokens === "number" && {
      outputTokens: row.output_tokens,
    }),
    ...(typeof row.failure_json === "string" && {
      failure: JSON.parse(row.failure_json) as ImageGenerationFailure,
    }),
    ...(typeof row.output_json === "string" && {
      output: JSON.parse(row.output_json) as AssetImageRunOutput,
    }),
  };
}

export function readImageRun(
  db: DatabaseSync,
  id: string,
): AssetImageRunSummary | null {
  if (!hasTable(db, "asset_image_run")) return null;
  const row = db
    .prepare(`SELECT ${summaryColumns} FROM asset_image_run r WHERE r.id=?`)
    .get(id);
  return row ? summary(row) : null;
}

/** 运行中的记录全部保留，其余按时间保留最近 100 条。 */
export function listImageRuns(
  db: DatabaseSync,
  project: { id: string; name: string },
): AssetImageTask[] {
  if (!hasTable(db, "asset_image_run")) return [];
  const rows = db
    .prepare(
      `WITH visible AS (
         SELECT sequence FROM asset_image_run WHERE status='running'
         UNION SELECT sequence FROM (
           SELECT sequence FROM asset_image_run WHERE status<>'running'
           ORDER BY sequence DESC LIMIT 100
         )
       )
       SELECT ${summaryColumns},r.prompt,r.dismissed_at,a.node_id
       FROM asset_image_run r LEFT JOIN asset a ON a.id = r.asset_id
       WHERE r.sequence IN (SELECT sequence FROM visible)
       ORDER BY r.sequence DESC`,
    )
    .all();
  return rows.map((row) => ({
    ...summary(row),
    projectId: project.id,
    projectName: project.name,
    prompt: String(row.prompt),
    ...(typeof row.node_id === "string" && { nodeId: row.node_id }),
    ...(typeof row.dismissed_at === "string" && {
      dismissedAt: row.dismissed_at,
    }),
  }));
}

/** 同一资源同时只有一次生成；调用方在同一写事务内登记。 */
export function insertImageRun(
  db: DatabaseSync,
  run: AssetImageRunStart,
): boolean {
  return (
    db
      .prepare(
        `INSERT OR IGNORE INTO asset_image_run
         (id,asset_id,worker_id,worker_pid,expires_at,status,model,size,prompt,started_at)
         VALUES(?,?,?,?,?,'running',?,?,?,?)`,
      )
      .run(
        run.id,
        run.assetId,
        run.workerId,
        run.workerPid,
        run.expiresAt,
        run.model,
        run.size,
        run.prompt,
        run.startedAt,
      ).changes === 1
  );
}

export function finishImageRun(
  db: DatabaseSync,
  id: string,
  workerId: string,
  result: AssetImageRunFinish,
): boolean {
  const updated = db
    .prepare(
      `UPDATE asset_image_run
       SET status=?,finished_at=?,elapsed_ms=?,input_tokens=?,output_tokens=?,
           failure_json=?,output_json=?
       WHERE id=? AND worker_id=? AND status='running'`,
    )
    .run(
      result.status,
      result.finishedAt,
      result.elapsedMs ?? null,
      result.usage?.inputTokens ?? null,
      result.usage?.outputTokens ?? null,
      result.failure ? JSON.stringify(result.failure) : null,
      result.output ? JSON.stringify(result.output) : null,
      id,
      workerId,
    );
  if (updated.changes === 1)
    db.prepare("UPDATE project SET updated_at=?").run(result.finishedAt);
  return updated.changes === 1;
}

export function abandonedImageRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
) {
  if (!hasTable(db, "asset_image_run")) return [];
  return db
    .prepare(
      "SELECT id,worker_id,worker_pid,expires_at FROM asset_image_run WHERE status='running'",
    )
    .all()
    .filter(
      (row) =>
        Number(row.expires_at) <= now ||
        (row.worker_id !== workerId && !processAlive(Number(row.worker_pid))),
    );
}

/** 恢复孤儿请求而不重发计费请求：只把记录改成中断。 */
export function interruptAbandonedImageRuns(
  db: DatabaseSync,
  workerId: string,
  now: number,
): void {
  for (const row of abandonedImageRuns(db, workerId, now)) {
    finishImageRun(db, String(row.id), String(row.worker_id), {
      finishedAt: new Date(now).toISOString(),
      status: "interrupted",
    });
  }
}

/** 副本没有 worker 接手：仍在运行的请求直接记为中断。 */
export function interruptRunningImageRuns(
  db: DatabaseSync,
  at: string,
): number {
  if (!hasTable(db, "asset_image_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE asset_image_run SET status='interrupted',finished_at=? WHERE status='running'",
      )
      .run(at).changes,
  );
}

/** 把已成功的生成从任务列表清理掉；记录本身保留，资源仍可追溯。 */
export function dismissFinishedImageRuns(db: DatabaseSync, at: string): number {
  if (!hasTable(db, "asset_image_run")) return 0;
  return Number(
    db
      .prepare(
        "UPDATE asset_image_run SET dismissed_at=? WHERE status='completed' AND dismissed_at IS NULL",
      )
      .run(at).changes,
  );
}

/** 资源删除时连同它的生成记录一起清理，不留指向已删资源的记录。 */
export function deleteImageRunsForAsset(
  db: DatabaseSync,
  assetId: string,
): void {
  if (!hasTable(db, "asset_image_run")) return;
  db.prepare("DELETE FROM asset_image_run WHERE asset_id=?").run(assetId);
}
