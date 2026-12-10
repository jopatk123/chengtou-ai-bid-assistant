import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import {
  technicalAnalysisKeys,
  type TechnicalAnalysisKey as ItemKey,
  type AnalysisConfirmation,
  type WorkingCopy,
} from "@chengtou/contracts";

function lockedVersion(db: DatabaseSync) {
  const row = db
    .prepare(
      "SELECT max(version) AS version FROM scope_version WHERE (SELECT status FROM step_state WHERE step_key='import')='completed'",
    )
    .get();
  return typeof row?.version === "number" ? row.version : null;
}
function latest(db: DatabaseSync, key: ItemKey) {
  return db
    .prepare(
      "SELECT * FROM analysis_result WHERE item_key=? ORDER BY version DESC LIMIT 1",
    )
    .get(key);
}
// Read only version metadata and the presence of content. Source blocks can be large.
function reviewResults(db: DatabaseSync, scopeVersion: number) {
  const rows = db
    .prepare(
      `
    SELECT a.item_key, a.version, a.scope_version, a.error,
      CASE WHEN a.item_key='techRequirements' THEN
        coalesce(json_array_length(a.payload_json, '$.items'),0) + coalesce(json_array_length(a.payload_json, '$.rules'),0)
      ELSE json_array_length(a.payload_json) END AS content_count
    FROM analysis_result a
    WHERE a.version=(SELECT max(b.version) FROM analysis_result b WHERE b.item_key=a.item_key)
  `,
    )
    .all();
  const versions: Partial<Record<ItemKey, number>> = {};
  for (const key of technicalAnalysisKeys) {
    const row = rows.find((entry) => entry.item_key === key);
    if (
      row &&
      row.scope_version === scopeVersion &&
      row.error === null &&
      Number(row.content_count) > 0
    )
      versions[key] = Number(row.version);
  }
  return {
    versions,
    ready: technicalAnalysisKeys.every((key) => versions[key] !== undefined),
    stale: rows.some((row) => row.scope_version !== scopeVersion),
  };
}

export function confirmAnalysis(
  folder: string,
  expected: AnalysisConfirmation,
) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const scope = lockedVersion(db);
    if (!scope || scope !== expected?.scopeVersion)
      throw new Error("投标范围已变化，请重新核对。");
    if (db.prepare("SELECT mode FROM project").get()?.mode !== "technical")
      throw new Error("当前确认入口仅支持技术标。");
    const { ready, versions } = reviewResults(db, scope);
    if (
      !ready ||
      !technicalAnalysisKeys.every(
        (key) => versions[key] === expected.versions?.[key],
      )
    )
      throw new Error("必选解析尚未完成或版本已变化，请重新核对。");
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO analysis_confirmation VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    ).run(scope, JSON.stringify(versions), now);
    const updated = db
      .prepare(
        "UPDATE step_state SET status='completed' WHERE step_key='analysis' AND status!='completed'",
      )
      .run();
    if (updated.changes) db.prepare("UPDATE project SET updated_at=?").run(now);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

export function readAnalysis<T>(folder: string, key: ItemKey) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const row = latest(db, key);
    return {
      lockedVersion: lockedVersion(db),
      result: row
        ? {
            version: Number(row.version),
            scopeVersion: Number(row.scope_version),
            payload: JSON.parse(String(row.payload_json)) as T | null,
            error: row.error ? String(row.error) : undefined,
          }
        : null,
    };
  } finally {
    db.close();
  }
}
export function runAnalysis<T>(
  folder: string,
  key: ItemKey,
  expectedVersion: number,
  extract: (copy: WorkingCopy) => T,
) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    if (
      !Number.isSafeInteger(expectedVersion) ||
      lockedVersion(db) !== expectedVersion
    )
      throw new Error("投标范围已变化，请核对当前锁定版本");
    const row = db
      .prepare("SELECT payload_json FROM scope_version WHERE version=?")
      .get(expectedVersion)!;
    const copy = JSON.parse(String(row.payload_json)) as WorkingCopy;
    let payload: T | null = null,
      error: string | null = null;
    try {
      payload = extract(copy);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : "解析失败";
    }
    const json = JSON.stringify(payload),
      previous = latest(db, key);
    const changed =
      previous?.scope_version !== expectedVersion ||
      previous.payload_json !== json ||
      previous.error !== error;
    if (changed) {
      const now = new Date().toISOString();
      db.prepare(
        "INSERT INTO analysis_result(item_key,version,scope_version,payload_json,error,created_at) VALUES (?,?,?,?,?,?)",
      ).run(
        key,
        Number(previous?.version ?? 0) + 1,
        expectedVersion,
        json,
        error,
        now,
      );
      db.prepare("UPDATE project SET updated_at=?").run(now);
    }
    const review = reviewResults(db, expectedVersion);
    db.prepare(
      "UPDATE step_state SET status=? WHERE step_key='analysis' AND (status!='completed' OR ?)",
    ).run(
      review.stale
        ? "stale"
        : review.ready
          ? "awaiting_confirmation"
          : "in_progress",
      Number(changed),
    );
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
