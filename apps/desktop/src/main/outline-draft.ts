import {
  knownSections,
  latestSuboutlines,
} from "./modules/outline/section-snapshots";
import {
  workspaceKey,
  editableChapter,
  rebaseChapter,
} from "./modules/outline/workspace";
import { plannedSections } from "./modules/outline/section-nodes";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  chapterTakesScore,
  type TechnicalScores,
  CHAPTER_ATTRIBUTES,
  CONTENT_MODES,
  contentModeAllowed,
  defaultChapterAttribute,
  defaultContentMode,
  type ChapterAttribute,
  type ContentMode,
  type OutlineChapter,
  type OutlineDraft,
  type OutlineDraftChapter,
  type SaveOutlineDraftRequest,
  type SaveOutlineDraftResult,
} from "@chengtou/contracts";
import {
  readAnalysisFromDatabase,
  confirmedAnalysis,
  lockedVersion,
} from "./analysis-results";
import { readCurrentCandidates } from "./outline-candidates";

/** 手工新增章节的 ID 前缀；其余 ID 都必须能对上当前候选。 */
const manualId = /^manual:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const maxChapters = 200;
const maxTitleLength = 80;
const maxNoteLength = 200;

export function newManualChapterId(): string {
  return `manual:${randomUUID()}`;
}

function draftRow(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT scope_version,analysis_confirmed_at,analysis_revision,chapters_json,saved_at,version FROM outline_draft WHERE id=1",
    )
    .get();
}

/**
 * 旧草稿的章节没有内容和属性字段：按标题补默认值，避免旧项目读出来是空白模式。
 */
export function normalizeChapter(raw: Partial<OutlineChapter>): OutlineChapter {
  const title = typeof raw.title === "string" ? raw.title : "";
  const attribute = CHAPTER_ATTRIBUTES.includes(
    raw.attribute as ChapterAttribute,
  )
    ? (raw.attribute as ChapterAttribute)
    : defaultChapterAttribute(title);
  const contentMode =
    CONTENT_MODES.includes(raw.contentMode as ContentMode) &&
    contentModeAllowed(attribute, raw.contentMode as ContentMode)
      ? (raw.contentMode as ContentMode)
      : defaultContentMode(attribute);
  return {
    id: String(raw.id),
    title,
    ...(raw.source ? { source: raw.source } : {}),
    ...(raw.sectionBase !== undefined ? { sectionBase: raw.sectionBase } : {}),
    ...(raw.sections ? { sections: raw.sections } : {}),
    ...(raw.targetWords ? { targetWords: raw.targetWords } : {}),
    ...(raw.note ? { note: raw.note } : {}),
    contentMode,
    attribute,
  };
}

function outlineDraft(
  row: NonNullable<ReturnType<typeof draftRow>>,
  needsReview: boolean,
): OutlineDraft {
  const chapters = JSON.parse(
    String(row.chapters_json),
  ) as Partial<OutlineChapter>[];
  return {
    scopeVersion: Number(row.scope_version),
    analysisConfirmedAt: String(row.analysis_confirmed_at),
    analysisRevision:
      row.analysis_revision === null ? null : String(row.analysis_revision),
    version: Number(row.version),
    chapters: chapters.map(normalizeChapter),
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

/** 逐条校验提交的章节，并带回出处：手工章节没有出处，其余必须对上当前候选。 */
function resolveChapters(
  db: DatabaseSync,
  latest: ReturnType<typeof latestSuboutlines>,
  request: SaveOutlineDraftRequest,
  candidates: { id: string; title: string; source: OutlineChapter["source"] }[],
): OutlineChapter[] {
  const chapters = request?.chapters;
  if (!Array.isArray(chapters)) throw new Error("一级目录草稿请求无效。");
  // 草稿允许先清空（确认时才要求至少一章），这样「全部移出再重选」也能保存。
  if (chapters.length > maxChapters)
    throw new Error(`一级章节不能超过 ${maxChapters} 个。`);
  if (typeof request.analysisRevision !== "string" || !request.analysisRevision)
    throw new Error("一级目录草稿请求无效。");
  if (
    !Number.isSafeInteger(request.expectedVersion) ||
    request.expectedVersion < 0
  )
    throw new Error("一级目录草稿请求无效。");
  const byId = new Map(
    candidates.map((candidate) => [candidate.id, candidate]),
  );
  const seen = new Set<string>();
  return chapters.map((chapter: OutlineDraftChapter) => {
    if (typeof chapter?.id !== "string" || !chapter.id)
      throw new Error("一级章节缺少编号。");
    if (seen.has(chapter.id)) throw new Error("同一章节不能出现两次。");
    seen.add(chapter.id);
    const title = typeof chapter.title === "string" ? chapter.title.trim() : "";
    if (!title) throw new Error("一级章节标题不能为空。");
    if (title.length > maxTitleLength)
      throw new Error(`一级章节标题不能超过 ${maxTitleLength} 字。`);
    const note = typeof chapter.note === "string" ? chapter.note.trim() : "";
    if (note.length > maxNoteLength)
      throw new Error(`写作要求不能超过 ${maxNoteLength} 字。`);
    if (!CHAPTER_ATTRIBUTES.includes(chapter.attribute))
      throw new Error("一级章节属性无效。");
    if (!CONTENT_MODES.includes(chapter.contentMode))
      throw new Error("内容模式无效。");
    if (!contentModeAllowed(chapter.attribute, chapter.contentMode))
      throw new Error(`「${title}」的属性不支持所选内容模式。`);
    const targetWords = chapter.targetWords;
    if (
      targetWords !== undefined &&
      (!Number.isSafeInteger(targetWords) ||
        targetWords < 100 ||
        targetWords > 600000)
    )
      throw new Error("章节字数无效。");
    const saved = latest.get(chapter.id);
    if (
      chapter.sectionBase !== undefined &&
      chapter.sectionBase !== (saved?.id ?? null)
    )
      throw new Error("小节已更新，请重新读取目录。");
    const sections =
      chapter.sections === undefined
        ? undefined
        : plannedSections(
            chapter.sections,
            knownSections(db, saved, chapter.sections),
          );
    const candidate = byId.get(chapter.id);
    if (!candidate && !manualId.test(chapter.id))
      throw new Error("一级目录候选已变化，请重新选择。");
    return {
      id: chapter.id,
      title,
      ...(chapter.sectionBase !== undefined
        ? { sectionBase: chapter.sectionBase }
        : {}),
      ...(sections?.length ? { sections } : {}),
      ...(targetWords ? { targetWords } : {}),
      ...(note ? { note } : {}),
      contentMode: chapter.contentMode,
      attribute: chapter.attribute,
      ...(candidate ? { source: candidate.source } : {}),
    };
  });
}

export function saveOutlineDraft(
  folder: string,
  request: SaveOutlineDraftRequest,
  afterSave?: (db: DatabaseSync) => void,
): SaveOutlineDraftResult {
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
    const previous = draftRow(db);
    const latest = latestSuboutlines(db);
    const replacing = request.replaceKey !== undefined;
    if (replacing && request.replaceKey !== workspaceKey(db))
      throw new Error("目录或评分已变化，请重新核对。");
    const restore =
      request.restoreBackup && replacing
        ? db
            .prepare("SELECT * FROM outline_backup WHERE revision=?")
            .get(analysisRevision)
        : undefined;
    if (request.restoreBackup && !restore)
      throw new Error("没有可恢复的目录。");
    const proposed: OutlineDraftChapter[] = restore
      ? JSON.parse(String(restore.chapters_json))
      : request.chapters;
    const chapters = resolveChapters(
      db,
      latest,
      {
        ...request,
        chapters: replacing
          ? proposed.map((c) => rebaseChapter(c, latest.get(c.id)))
          : proposed,
      },
      candidates,
    );
    // 展示用的最新小节编号不属于用户修改。只改选章时保留原始草稿，
    // 让撤销选章后仍能命中已确认的版本，不误报正文过期。
    if (previous?.analysis_revision === analysisRevision) {
      const prior = outlineDraft(previous, false).chapters;
      for (const chapter of chapters) {
        const old = prior.find((c) => c.id === chapter.id);
        if (!old) continue;
        const visible = editableChapter(old, latest.get(old.id));
        if (
          JSON.stringify(visible.sections ?? []) ===
          JSON.stringify(chapter.sections ?? [])
        ) {
          chapter.sections = old.sections;
          chapter.sectionBase = old.sectionBase;
        }
      }
    }
    if (replacing && previous?.analysis_revision === analysisRevision) {
      const old = outlineDraft(previous, false);
      const coverage = db
        .prepare(
          "SELECT score_id,chapter_id,not_applicable_reason FROM outline_score_mapping WHERE scope_version=? AND analysis_revision=?",
        )
        .all(scopeVersion, analysisRevision);
      db.prepare("INSERT OR REPLACE INTO outline_backup VALUES(1,?,?,?,?)").run(
        analysisRevision,
        old.savedAt,
        JSON.stringify(
          old.chapters.map((c) => editableChapter(c, latest.get(c.id))),
        ),
        JSON.stringify(coverage),
      );
    }
    if (restore) {
      db.prepare(
        "DELETE FROM outline_score_mapping WHERE scope_version=? AND analysis_revision=?",
      ).run(scopeVersion, analysisRevision);
      const insert = db.prepare(
        "INSERT INTO outline_score_mapping VALUES(?,?,?,?,?)",
      );
      for (const row of JSON.parse(String(restore.coverage_json)))
        insert.run(
          scopeVersion,
          analysisRevision,
          row.score_id,
          row.chapter_id,
          row.not_applicable_reason,
        );
    } else if (request.initialMappings !== undefined) {
      if ((previous && !replacing) || !Array.isArray(request.initialMappings))
        throw new Error("已有草稿，不能套用初始映射。");
      const scores = readAnalysisFromDatabase<TechnicalScores>(
        db,
        "techRequirements",
      ).result?.payload?.items;
      const remaining = new Set(scores?.map((s) => s.id));
      if (replacing) {
        db.prepare(
          "DELETE FROM outline_score_mapping WHERE scope_version=? AND analysis_revision=? AND chapter_id IS NOT NULL",
        ).run(scopeVersion, analysisRevision);
        for (const row of db
          .prepare(
            "SELECT score_id FROM outline_score_mapping WHERE scope_version=? AND analysis_revision=?",
          )
          .all(scopeVersion, analysisRevision))
          remaining.delete(String(row.score_id));
      }
      const targets = new Set(
        chapters.filter((c) => chapterTakesScore(c.attribute)).map((c) => c.id),
      );
      if (!remaining.size && !replacing) throw new Error("缺少技术评分。");
      const insert = db.prepare(
        "INSERT INTO outline_score_mapping(scope_version,analysis_revision,score_id,chapter_id) VALUES (?,?,?,?)",
      );
      for (const mapping of request.initialMappings) {
        if (
          !remaining.delete(mapping?.scoreId) ||
          !targets.has(mapping.chapterId)
        )
          throw new Error("初始评分映射无效。");
        insert.run(
          scopeVersion,
          analysisRevision,
          mapping.scoreId,
          mapping.chapterId,
        );
      }
      if (remaining.size) throw new Error("初始映射未覆盖全部评分。");
    }
    const chaptersJson = JSON.stringify(chapters);
    if (previous) {
      const needsReview =
        previous.scope_version !== scopeVersion ||
        previous.analysis_revision !== analysisRevision;
      // Closing can retry a save whose response has not reached the window yet.
      if (!replacing && !needsReview && previous.chapters_json === chaptersJson)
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
    afterSave?.(db);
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
