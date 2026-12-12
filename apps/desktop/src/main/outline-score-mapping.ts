import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  chapterTakesScore,
  type OutlineScoreDecision,
  type OutlineScoreMappings,
  type SaveOutlineScoreMappingRequest,
  type TechnicalScores,
} from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "./analysis-results";
import { readOutlineDraftFromDatabase } from "./outline-draft";

function currentBasis(db: DatabaseSync) {
  const draft = readOutlineDraftFromDatabase(db);
  if (!draft || draft.needsReview) return null;
  const scores = readAnalysisFromDatabase<TechnicalScores>(
    db,
    "techRequirements",
  );
  if (!scores.analysisRevision || !scores.result || scores.result.error)
    return null;

  const chapterIds = new Set(
    draft.chapters
      .filter(({ attribute }) => chapterTakesScore(attribute))
      .map(({ id }) => id),
  );
  const basisKey = JSON.stringify([
    draft.scopeVersion,
    scores.analysisRevision,
    draft.chapters.map(({ id, attribute }) => [id, attribute]),
  ]);
  return {
    basisKey,
    scopeVersion: draft.scopeVersion,
    analysisRevision: scores.analysisRevision,
    chapterIds,
    chapters: draft.chapters,
    scores: scores.result.payload?.items ?? [],
  };
}

export function readOutlineScoreMappingsFromDatabase(db: DatabaseSync) {
  const basis = currentBasis(db);
  if (!basis) return null;
  const rows = db
    .prepare(
      `SELECT score_id,chapter_id,not_applicable_reason FROM outline_score_mapping
        WHERE scope_version=? AND analysis_revision=?`,
    )
    .all(basis.scopeVersion, basis.analysisRevision);

  const byScore = new Map(
    rows.map((row): [string, OutlineScoreDecision] => [
      String(row.score_id),
      typeof row.chapter_id === "string"
        ? { kind: "chapter", chapterId: row.chapter_id }
        : {
            kind: "not_applicable",
            reason: String(row.not_applicable_reason),
          },
    ]),
  );
  const mappings: OutlineScoreMappings = {
    basisKey: basis.basisKey,
    chapters: basis.chapters,
    items: basis.scores.map(({ id }) => {
      const decision = byScore.get(id) ?? null;
      const status = !decision
        ? "unmapped"
        : decision.kind === "not_applicable"
          ? "not_applicable"
          : basis.chapterIds.has(decision.chapterId)
            ? "mapped"
            : "chapter_excluded";
      return { scoreId: id, decision, status };
    }),
  };
  return {
    scopeVersion: basis.scopeVersion,
    analysisRevision: basis.analysisRevision,
    mappings,
  };
}

export function readOutlineScoreMappings(
  folder: string,
): OutlineScoreMappings | null {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readOutlineScoreMappingsFromDatabase(db)?.mappings ?? null;
  } finally {
    db.close();
  }
}

export function saveOutlineScoreMapping(
  folder: string,
  request: SaveOutlineScoreMappingRequest,
): void {
  if (
    typeof request?.basisKey !== "string" ||
    typeof request.scoreId !== "string"
  )
    throw new Error("评分映射请求无效。");

  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const basis = currentBasis(db);
    if (!basis || basis.basisKey !== request.basisKey)
      throw new Error("解析或已选章节已变化，请重新核对。");
    if (!basis.scores.some(({ id }) => id === request.scoreId))
      throw new Error("评分项不属于当前确认的技术评分结果。");

    let chapterId: string | null = null;
    let reason: string | null = null;
    const decision = request.decision;
    if (decision?.kind === "chapter") {
      // 技术评分只能挂技术或通用属性的章节（功能需求 §5.4 规则 3）。
      const chapter = basis.chapters.find(
        ({ id }) => id === decision.chapterId,
      );
      if (!chapter) throw new Error("只能映射到当前草稿已选章节。");
      if (!chapterTakesScore(chapter.attribute))
        throw new Error(
          `「${chapter.title}」的章节属性不接受技术评分，请改映射或调整章节属性。`,
        );
      chapterId = decision.chapterId;
    } else if (decision?.kind === "not_applicable") {
      if (typeof decision.reason !== "string" || !decision.reason.trim())
        throw new Error("标记不适用时须填写理由。");
      reason = decision.reason.trim();
    } else if (decision !== null) {
      throw new Error("评分映射选项无效。");
    }

    const key = [
      basis.scopeVersion,
      basis.analysisRevision,
      request.scoreId,
    ] as const;
    const saved =
      decision === null
        ? db
            .prepare(
              `DELETE FROM outline_score_mapping
        WHERE scope_version=? AND analysis_revision=? AND score_id=?`,
            )
            .run(...key)
        : db
            .prepare(
              `INSERT INTO outline_score_mapping VALUES (?,?,?,?,?)
        ON CONFLICT(scope_version,analysis_revision,score_id) DO UPDATE SET
          chapter_id=excluded.chapter_id,
          not_applicable_reason=excluded.not_applicable_reason
        WHERE chapter_id IS NOT excluded.chapter_id
          OR not_applicable_reason IS NOT excluded.not_applicable_reason`,
            )
            .run(...key, chapterId, reason);
    if (saved.changes)
      db.prepare("UPDATE project SET updated_at=?").run(
        new Date().toISOString(),
      );
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
