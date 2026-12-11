import { queryOptions } from "@tanstack/react-query";

/** 键挂在 workbench 前缀下，正文、事实和解析变更时随既有失效一起刷新。 */
export function writingConsistencyOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "writingConsistency"] as const,
    queryFn: () => window.projects.readWritingConsistency(projectId),
    refetchOnMount: "always" as const,
  });
}
