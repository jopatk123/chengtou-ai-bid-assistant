import { queryOptions } from "@tanstack/react-query";

/** 键挂在 workbench 前缀下，目录、解析或事实步骤的既有失效会一并刷新事实表。 */
export function factSheetOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "factSheet"] as const,
    queryFn: () => window.projects.readFactSheet(projectId),
    refetchOnMount: "always" as const,
  });
}

/** 引用查看（FR-FCT-07）：每条事实被哪些已采用正文引用。 */
export function factReferencesOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "factReferences"] as const,
    queryFn: () => window.projects.readFactReferences(projectId),
    refetchOnMount: "always" as const,
  });
}
