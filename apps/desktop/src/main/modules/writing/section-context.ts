import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  SectionScoreEvidence,
  SectionWritingContext,
  ServicePeriodFact,
  TechnicalScores,
} from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "../../analysis-results";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";
import { readServicePeriodFromDatabase } from "../../project-facts";

type Source = ServicePeriodFact["source"];
function citation({ fileId, generation, ordinal, row, label }: Source): Source {
  return {
    fileId,
    generation,
    ordinal,
    ...(row === undefined ? {} : { row }),
    label,
  };
}

/** Requires the caller's transaction; never reads source files or invokes a model. */
export function readSectionWritingContextFromDatabase(
  db: DatabaseSync,
  chapterId: string,
): SectionWritingContext {
  if (typeof chapterId !== "string" || !chapterId || chapterId.length > 512)
    throw new Error("章节编号无效。");
  const outline = readOutlineSelectionFromDatabase(db);
  if (!outline.confirmation) return { status: "outline_required" };
  if (outline.needsReview) return { status: "outline_stale" };
  const { id, snapshot } = outline.confirmation;
  const selected = snapshot.chapters.find(
    (chapter) => chapter.id === chapterId,
  );
  if (!selected) return { status: "chapter_excluded" };
  const chapter = { id: selected.id, title: selected.title };

  const period = readServicePeriodFromDatabase(db, outline);
  if (!period.confirmation) return { status: "fact_required" };
  if (period.needsReview) return { status: "fact_stale" };

  const analysis = readAnalysisFromDatabase<TechnicalScores>(
    db,
    "techRequirements",
  );
  const { result } = analysis;
  if (
    !result ||
    result.error ||
    analysis.analysisRevision !== snapshot.analysisRevision ||
    analysis.lockedVersion !== snapshot.scopeVersion ||
    result.scopeVersion !== snapshot.scopeVersion
  )
    return { status: "evidence_unavailable" };

  const byId = new Map(result.payload?.items.map((score) => [score.id, score]));
  const scores: SectionScoreEvidence[] = [];
  for (const { status, decision, scoreId } of snapshot.coverage) {
    if (
      status !== "mapped" ||
      decision?.kind !== "chapter" ||
      decision.chapterId !== chapterId
    )
      continue;
    const score = byId.get(scoreId);
    const source = score && result.payload?.sources[score.sourceKey];
    if (!score || !source) return { status: "evidence_unavailable" };
    scores.push({
      id: score.id,
      name: score.name,
      points: score.points,
      criterion: score.criterion,
      source: citation({ ...source, row: score.row }),
    });
  }
  const fact = period.confirmation.fact;
  const versions = {
    scope: snapshot.scopeVersion,
    analysis: snapshot.analysisRevision,
    outlineConfirmation: id,
    servicePeriodConfirmation: period.confirmation.id,
    technicalScores: result.version,
    servicePeriodAnalysis: fact.analysisResultVersion,
  };
  const basisKey = createHash("sha256")
    .update(JSON.stringify(["section-writing-context:v1", chapterId, versions]))
    .digest("hex");
  return {
    status: "ready",
    basisKey,
    chapter,
    versions,
    servicePeriod: { value: fact.value, source: citation(fact.source) },
    scores,
  };
}

export function readSectionWritingContext(
  folder: string,
  chapterId: string,
): SectionWritingContext {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readSectionWritingContextFromDatabase(db, chapterId);
  } finally {
    db.close();
  }
}
