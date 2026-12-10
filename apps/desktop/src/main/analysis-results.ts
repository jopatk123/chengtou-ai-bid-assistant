import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { WorkingCopy } from "@chengtou/contracts";

type ItemKey =
  | "responseFileRequirements"
  | "partAInfo"
  | "projectOverview"
  | "projectInfo"
  | "techRequirements"
  | "deliveryAndServiceRequirements";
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
    if (
      previous?.scope_version !== expectedVersion ||
      previous.payload_json !== json ||
      previous.error !== error
    ) {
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
    const stale = db
      .prepare(
        `SELECT 1 FROM analysis_result a WHERE a.version=(SELECT max(b.version) FROM analysis_result b WHERE b.item_key=a.item_key) AND a.scope_version!=? LIMIT 1`,
      )
      .get(expectedVersion);
    db.prepare("UPDATE step_state SET status=? WHERE step_key='analysis'").run(
      stale ? "stale" : "in_progress",
    );
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
