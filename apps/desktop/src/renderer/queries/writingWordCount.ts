import { queryOptions } from "@tanstack/react-query";

/** 键挂在 workbench 前缀下，正文、计划和事实变更时随既有失效一起刷新。 */
export function writingWordCountOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "writingWordCount"] as const,
    queryFn: () => window.projects.readWritingWordCount(projectId),
    refetchOnMount: "always" as const,
  });
}
