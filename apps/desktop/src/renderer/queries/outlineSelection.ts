import { type QueryClient, useQuery } from "@tanstack/react-query";

export function useOutlineSelection(
  projectId: string,
  production: boolean,
  analysisRevision?: string,
) {
  return useQuery({
    queryKey: ["outlineSelection", projectId, analysisRevision],
    queryFn: () => window.projects.readOutlineSelection(projectId),
    enabled: production,
    refetchOnMount: "always",
  });
}

export function refreshOutlineSelection(
  client: QueryClient,
  projectId: string,
) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["outlineSelection", projectId] }),
    client.invalidateQueries({ queryKey: ["writing-outline", projectId] }),
    client.invalidateQueries({ queryKey: ["suboutline", projectId] }),
    client.invalidateQueries({ queryKey: ["servicePeriod", projectId] }),
    client.invalidateQueries({ queryKey: ["sectionDraft", projectId] }),
    client.invalidateQueries({ queryKey: ["localDraftExport", projectId] }),
    client.invalidateQueries({ queryKey: ["workbench", projectId] }),
    client.invalidateQueries({ queryKey: ["projects"] }),
  ]);
}
