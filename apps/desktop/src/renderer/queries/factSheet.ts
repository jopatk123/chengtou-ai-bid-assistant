import { queryOptions } from "@tanstack/react-query";

/** 键挂在 workbench 前缀下，目录、解析或事实步骤的既有失效会一并刷新事实表。 */
export function factSheetOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "factSheet"] as const,
    queryFn: () => window.projects.readFactSheet(projectId),
    refetchOnMount: "always" as const,
  });
}
