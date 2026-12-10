import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  OutlineDraft,
  SaveOutlineDraftRequest,
  SaveOutlineDraftResult,
} from "@chengtou/contracts";
import { confirmedAnalysis, lockedVersion } from "./analysis-results";
import { readCurrentCandidates } from "./outline-candidates";

function draftRow(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT scope_version,analysis_confirmed_at,analysis_revision,chapters_json,saved_at,version FROM outline_draft WHERE id=1",
    )
    .get();
}

function outlineDraft(
  row: NonNullable<ReturnType<typeof draftRow>>,
  needsReview: boolean,
): OutlineDraft {
  return {
    scopeVersion: Number(row.scope_version),
    analysisConfirmedAt: String(row.analysis_confirmed_at),
    analysisRevision:
      row.analysis_revision === null ? null : String(row.analysis_revision),
    version: Number(row.version),
    chapters: JSON.parse(String(row.chapters_json)) as OutlineDraft["chapters"],
    savedAt: String(row.saved_at),
    needsReview,
  };
}

export function readOutlineDraftFromDatabase(
  db: DatabaseSync,
): OutlineDraft | null {
  const row = draftRow(db);
  if (!row) return null;
  const scope = lockedVersion(db);
  return outlineDraft(
    row,
    scope === null ||
      row.scope_version !== scope ||
      confirmedAnalysis(db, scope)?.revision !== row.analysis_revision,
  );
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
): SaveOutlineDraftResult {
  const ids = request?.candidateIds;
  if (
    !Array.isArray(ids) ||
    typeof request.analysisRevision !== "string" ||
    !request.analysisRevision ||
    !Number.isSafeInteger(request.expectedVersion) ||
    request.expectedVersion < 0 ||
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

    const previous = draftRow(db);
    const chaptersJson = JSON.stringify(chapters);
    if (previous) {
      const needsReview =
        previous.scope_version !== scopeVersion ||
        previous.analysis_revision !== analysisRevision;
      // Closing can retry a save whose response has not reached the window yet.
      if (!needsReview && previous.chapters_json === chaptersJson)
        return { status: "saved", draft: outlineDraft(previous, false) };
      if (previous.version !== request.expectedVersion)
        return {
          status: "conflict",
          draft: outlineDraft(previous, needsReview),
        };
    } else if (request.expectedVersion !== 0) {
      throw new Error("已保存的草稿不存在，请重新打开项目。");
    }

    const now = new Date().toISOString();
    const version = request.expectedVersion + 1;
    db.prepare(
      `INSERT INTO outline_draft(id,scope_version,analysis_confirmed_at,analysis_revision,chapters_json,saved_at,version)
        VALUES (1,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        scope_version=excluded.scope_version, analysis_confirmed_at=excluded.analysis_confirmed_at,
        analysis_revision=excluded.analysis_revision, chapters_json=excluded.chapters_json,
        saved_at=excluded.saved_at, version=excluded.version`,
    ).run(
      scopeVersion,
      analysisConfirmedAt,
      analysisRevision,
      chaptersJson,
      now,
      version,
    );
    db.prepare("UPDATE project SET updated_at=?").run(now);
    db.exec("COMMIT");
    return {
      status: "saved",
      draft: {
        scopeVersion,
        analysisConfirmedAt,
        analysisRevision,
        version,
        chapters,
        savedAt: now,
        needsReview: false,
      },
    };
  } finally {
    db.close();
  }
}
