import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  OutlineReviewIssue,
  TechnicalScores,
  WritingOutlineNode,
} from "@chengtou/contracts";
import { promptId } from "../../../../../../packages/prompts/src/outline.review/v1";
import { readAnalysisFromDatabase } from "../analysis/analysis-results";
import { readOutlineSelectionFromDatabase } from "./outline-confirmation";
import { findOutlineReviewIssues } from "./outline-review-checks";
import { readWritingOutlineFromDatabase } from "./writing-outline";

export type OutlineReviewBasis =
  | { status: "outline_required" | "stale" }
  | {
      status: "ready";
      /** 覆盖目录树、评分覆盖和提示词版本；AI 意见只在指纹一致时有效。 */
      basisKey: string;
      /** 发送给模型的材料原文；指纹即由它派生，读取与发送不会各算一份。 */
      materialJson: string;
      nodeIds: string[];
      nodes: Map<string, WritingOutlineNode>;
      /** 程序检查意见，与 AI 检查共用同一份目录依据。 */
      findings: OutlineReviewIssue[];
    };

/** 目录审核依据：写作树、评分覆盖和程序已发现的问题。 */
export function readOutlineReviewBasis(db: DatabaseSync): OutlineReviewBasis {
  const outline = readOutlineSelectionFromDatabase(db);
  const confirmation = outline.confirmation;
  if (!confirmation) return { status: "outline_required" };
  const nodes = readWritingOutlineFromDatabase(db, outline);
  if (outline.needsReview || nodes.some(({ needsReview }) => needsReview))
    return { status: "stale" };

  const scores = readAnalysisFromDatabase<TechnicalScores>(
    db,
    "techRequirements",
  );
  const scoreNames = new Map(
    (scores.result?.payload?.items ?? []).map(
      ({ id, name }) => [id, name] as const,
    ),
  );
  const coverage = confirmation.snapshot.coverage;
  const findings = findOutlineReviewIssues({ nodes, coverage, scoreNames });
  const materialJson = JSON.stringify({
    outline: nodes.map(({ id, number, title, depth, isLeaf }) => ({
      id,
      number,
      title,
      depth,
      isLeaf,
    })),
    scores: coverage.map(({ scoreId, status }) => ({
      scoreId,
      name: scoreNames.get(scoreId)?.trim() || scoreId,
      status,
    })),
    programIssues: findings.map(({ code, number, message }) => ({
      code,
      ...(number && { number }),
      message,
    })),
  });
  return {
    status: "ready",
    basisKey: createHash("sha256")
      .update(JSON.stringify(["outline-review-ai:v1", promptId, materialJson]))
      .digest("hex"),
    materialJson,
    nodeIds: nodes.map(({ id }) => id),
    nodes: new Map(nodes.map((node) => [node.id, node] as const)),
    findings,
  };
}
