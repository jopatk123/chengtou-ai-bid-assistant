import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  OutlineDraft,
  SaveOutlineDraftRequest,
} from "@chengtou/contracts";
import { confirmedAnalysis, lockedVersion } from "./analysis-results";
import { readCurrentCandidates } from "./outline-candidates";

export function readOutlineDraftFromDatabase(
  db: DatabaseSync,
): OutlineDraft | null {
  const row = db
    .prepare(
      "SELECT scope_version,analysis_confirmed_at,analysis_revision,chapters_json,saved_at FROM outline_draft WHERE id=1",
    )
    .get();
  if (!row) return null;
  const scopeVersion = Number(row.scope_version);
  const analysisConfirmedAt = String(row.analysis_confirmed_at);
  return {
    scopeVersion,
    analysisConfirmedAt,
    chapters: JSON.parse(String(row.chapters_json)) as OutlineDraft["chapters"],
    savedAt: String(row.saved_at),
    needsReview:
      lockedVersion(db) !== scopeVersion ||
      confirmedAnalysis(db, scopeVersion)?.revision !== row.analysis_revision,
  };
}

export function readOutlineDraft(folder: string): OutlineDraft | null {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readOutlineDraftFromDatabase(db);
  } finally {
    db.close();
  }
}

export function saveOutlineDraft(
  folder: string,
  request: SaveOutlineDraftRequest,
): void {
  const ids = request?.candidateIds;
  if (
    !Array.isArray(ids) ||
    typeof request.analysisRevision !== "string" ||
    !request.analysisRevision ||
    ids.some((id) => typeof id !== "string" || id.length === 0) ||
    new Set(ids).size !== ids.length
  )
    throw new Error("一级章节选择无效。");

  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const { scopeVersion, analysisConfirmedAt, analysisRevision } = request;
    const candidates = readCurrentCandidates(
      db,
      scopeVersion,
      analysisConfirmedAt,
      analysisRevision,
    );
    const selectedIds = new Set(ids);
    const chapters = candidates.filter((chapter) =>
      selectedIds.has(chapter.id),
    );
    if (chapters.length !== selectedIds.size)
      throw new Error("一级目录候选已变化，请重新选择。");

    const now = new Date().toISOString();
    const written = db
      .prepare(
        `INSERT INTO outline_draft(id,scope_version,analysis_confirmed_at,analysis_revision,chapters_json,saved_at)
        VALUES (1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        scope_version=excluded.scope_version, analysis_confirmed_at=excluded.analysis_confirmed_at,
        analysis_revision=excluded.analysis_revision, chapters_json=excluded.chapters_json, saved_at=excluded.saved_at
        WHERE scope_version!=excluded.scope_version OR analysis_revision IS NOT excluded.analysis_revision
          OR chapters_json!=excluded.chapters_json`,
      )
      .run(
        scopeVersion,
        analysisConfirmedAt,
        analysisRevision,
        JSON.stringify(chapters),
        now,
      );
    if (written.changes) db.prepare("UPDATE project SET updated_at=?").run(now);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
