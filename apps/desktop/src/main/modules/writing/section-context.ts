import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ServicePeriodFact, TechnicalScores } from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "../../analysis-results";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";
import { readServicePeriodFromDatabase } from "../../project-facts";

type Source = ServicePeriodFact["source"];
type ScoreEvidence = {
  id: string;
  name: string;
  points: number;
  criterion: string;
  source: Source;
};

type SectionWritingContext =
  | {
      status:
        | "outline_required"
        | "outline_stale"
        | "chapter_excluded"
        | "fact_required"
        | "fact_stale"
        | "evidence_unavailable";
    }
  | {
      status: "ready";
      basisKey: string;
      chapter: { id: string; title: string };
      versions: {
        scope: number;
        analysis: string;
        outlineConfirmation: string;
        servicePeriodConfirmation: string;
        technicalScores: number;
        servicePeriodAnalysis: number;
      };
      servicePeriod: { value: string; source: Source };
      scores: ScoreEvidence[];
    };

function citation({ fileId, generation, ordinal, row, label }: Source): Source {
  return {
    fileId,
    generation,
    ordinal,
    ...(row === undefined ? {} : { row }),
    label,
  };
}

/** Local-only projection. It neither loads source files nor authorizes model use. */
export function readSectionWritingContext(
  folder: string,
  chapterId: string,
): SectionWritingContext {
  if (typeof chapterId !== "string" || !chapterId || chapterId.length > 512)
    throw new Error("章节编号无效。");
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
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

    const byId = new Map(
      result.payload?.items.map((score) => [score.id, score]),
    );
    const scores: ScoreEvidence[] = [];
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
      .update(
        JSON.stringify(["section-writing-context:v1", chapterId, versions]),
      )
      .digest("hex");
    return {
      status: "ready",
      basisKey,
      chapter,
      versions,
      servicePeriod: { value: fact.value, source: citation(fact.source) },
      scores,
    };
  } finally {
    db.close();
  }
}
