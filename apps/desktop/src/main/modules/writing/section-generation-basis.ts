import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  OutlineSelectionState,
  SavedSectionPlan,
  SectionGenerationBlocker,
  SectionWritingContext,
  WorkingCopy,
  WritingOutlineNode,
} from "@chengtou/contracts";
import { readSectionWritingContextFromDatabase } from "./section-context";
import { readLatestSectionPlanFromDatabase } from "./section-plan";
import {
  collectSectionSourceExcerpts,
  type SectionSourceExcerpt,
} from "./section-source-excerpts";

export type SectionGenerationBasis =
  | { status: SectionGenerationBlocker }
  | {
      status: "ready";
      inputKey: string;
      evidence: Extract<SectionWritingContext, { status: "ready" }>;
      saved: SavedSectionPlan;
      excerpts: SectionSourceExcerpt[];
      responseColumns?: string[];
    };

/** 只核对决定正文有效性的依据，不取相邻正文，避免相邻小节递归读取。 */
export function readSectionGenerationBasis(
  db: DatabaseSync,
  chapterId: string,
  outline?: OutlineSelectionState,
  tree?: WritingOutlineNode[],
): SectionGenerationBasis {
  const evidence = readSectionWritingContextFromDatabase(
    db,
    chapterId,
    outline,
    tree,
  );
  if (evidence.status !== "ready") return evidence;

  if (evidence.chapter.contentMode && evidence.chapter.contentMode !== "ai")
    return { status: "non_ai_chapter" };

  const saved = readLatestSectionPlanFromDatabase(db, chapterId);
  if (!saved) return { status: "plan_required" };
  if (saved.basisKey !== evidence.basisKey) return { status: "plan_stale" };

  const locked = db
    .prepare("SELECT payload_json FROM scope_version WHERE version=?")
    .get(evidence.versions.scope);
  if (typeof locked?.payload_json !== "string")
    return { status: "source_excerpt_unavailable" };
  let source: ReturnType<typeof collectSectionSourceExcerpts>;
  try {
    source = collectSectionSourceExcerpts(
      JSON.parse(locked.payload_json) as WorkingCopy,
      evidence,
      saved.plan.wantsTable,
    );
  } catch {
    return { status: "source_excerpt_unavailable" };
  }
  if (source.status !== "ready") return source;

  // 依据、计划和摘录决定候选是否仍有效；知识与事实同口径，只影响材料内容。
  const inputKey = createHash("sha256")
    .update(
      JSON.stringify([
        "section-generation-input:v2",
        evidence.basisKey,
        saved.id,
        source.excerpts,
        ...(source.responseColumns ? [source.responseColumns] : []),
      ]),
    )
    .digest("hex");
  return {
    status: "ready",
    inputKey,
    evidence,
    saved,
    excerpts: source.excerpts,
    ...(source.responseColumns && { responseColumns: source.responseColumns }),
  };
}
