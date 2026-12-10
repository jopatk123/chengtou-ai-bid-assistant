import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import {
  technicalAnalysisKeys,
  type TechnicalAnalysisKey as ItemKey,
  type AnalysisConfirmation,
  type WorkingCopy,
  type ManualConclusion,
  type ManualConclusionRequest,
  type AnalysisRunVersion,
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
      CASE WHEN json_extract(a.payload_json,'$.manual.state') IN ('not_mentioned','not_applicable')
        AND length(trim(json_extract(a.payload_json,'$.manual.reason'))) > 0 THEN 1
      WHEN a.item_key='techRequirements' THEN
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
    const value = row ? JSON.parse(String(row.payload_json)) : null;
    const manual: ManualConclusion | undefined = value?.manual;
    return {
      lockedVersion: lockedVersion(db),
      result: row
        ? {
            version: Number(row.version),
            scopeVersion: Number(row.scope_version),
            payload: manual ? null : (value as T | null),
            manual,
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
  version: AnalysisRunVersion,
  extract: (copy: WorkingCopy) => T,
) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const expectedVersion =
      typeof version === "number" ? version : version.scopeVersion;
    if (
      !Number.isSafeInteger(expectedVersion) ||
      lockedVersion(db) !== expectedVersion
    )
      throw new Error("投标范围已变化，请核对当前锁定版本");
    const previous = latest(db, key);
    if (typeof version !== "number" && "pendingOnly" in version) {
      if (version.pendingOnly !== true) throw new Error("批量执行参数无效。");
      if (
        previous &&
        (JSON.parse(String(previous.payload_json))?.manual ||
          (previous.scope_version === expectedVersion &&
            previous.error === null))
      )
        return;
    } else if (
      typeof version !== "number" &&
      version.replaceVersion !== previous?.version
    )
      throw new Error("结果版本已变化，请重新核对。");
    if (
      typeof version === "number" &&
      previous &&
      JSON.parse(String(previous.payload_json))?.manual
    )
      throw new Error("请明确确认替换人工结论。");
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
    publishResult(db, key, expectedVersion, previous, payload, error);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

function publishResult(
  db: DatabaseSync,
  key: ItemKey,
  expectedVersion: number,
  previous: ReturnType<typeof latest>,
  payload: unknown,
  error: string | null,
) {
  const json = JSON.stringify(payload);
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
}

export function saveManualConclusion(
  folder: string,
  request: ManualConclusionRequest,
) {
  const { key, state, scopeVersion, resultVersion } = request;
  const reason =
    typeof request.reason === "string" ? request.reason.trim() : "";
  if (
    !technicalAnalysisKeys.includes(key) ||
    !["not_mentioned", "not_applicable"].includes(state) ||
    !reason
  )
    throw new Error("请选择人工结论并填写核对依据。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    if (
      !Number.isSafeInteger(scopeVersion) ||
      scopeVersion !== lockedVersion(db)
    )
      throw new Error("投标范围已变化，请重新核对。");
    const previous = latest(db, key);
    const payload = { manual: { state, reason } };
    if (resultVersion !== (previous?.version ?? 0)) {
      if (
        previous?.version === resultVersion + 1 &&
        previous.scope_version === scopeVersion &&
        previous.payload_json === JSON.stringify(payload)
      )
        return;
      throw new Error("结果版本已变化，请重新核对。");
    }
    publishResult(db, key, scopeVersion, previous, payload, null);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
