import { queryOptions } from "@tanstack/react-query";

/** 键挂在 workbench 前缀下，目录、评分映射和子目录变更时随既有失效一起刷新。 */
export function outlineReviewOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "outlineReview"] as const,
    queryFn: () => window.projects.readOutlineReview(projectId),
    refetchOnMount: "always" as const,
  });
}
