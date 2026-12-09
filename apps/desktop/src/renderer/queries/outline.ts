import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";
import type { Provenance } from "./viewModels";

export type ReviewChecker = "program" | "ai";
export type ReviewSeverity = "error" | "warning" | "suggestion";
export type ReviewState = "open" | "adopted" | "ignored";

/** 目录审核意见：不自动修改目录，采纳前展示 diff，忽略须留理由（FR-OUT-08）。 */
export type OutlineReviewItem = {
  id: string;
  checker: ReviewChecker;
  severity: ReviewSeverity;
  message: string;
  nodeId?: string;
  proposal?: string;
  state: ReviewState;
  ignoreReason?: string;
};

/** 一级目录确认快照：确认时间、勾选集合和当时的评分覆盖（FR-OUT-10）。 */
export type OutlineConfirmation = {
  confirmedAt: string;
  includedCount: number;
  chapterCount: number;
  coveredScores: number;
  technicalScores: number;
};

export type OutlineReview = {
  targetWords: number;
  items: OutlineReviewItem[];
  reviewedAt?: string;
  provenance?: Provenance;
  confirmation?: OutlineConfirmation;
};

export function useOutlineReview(projectId: string) {
  return useQuery({
    queryKey: ["outlineReview", projectId],
    queryFn: async () => (await dataSource()).getOutlineReview(projectId),
  });
}
