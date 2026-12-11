import type { OutlineReviewIssue } from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";
import type { Provenance } from "./viewModels";

/** 一级目录确认快照：确认时间、勾选集合和当时的评分覆盖（FR-OUT-10）。 */
export type OutlineConfirmation = {
  confirmedAt: string;
  includedCount: number;
  chapterCount: number;
  coveredScores: number;
  technicalScores: number;
};

/** 演示数据里的目录审核；正式版读 `window.projects.readOutlineReview`。 */
export type OutlineReview = {
  targetWords: number;
  items: OutlineReviewIssue[];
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
