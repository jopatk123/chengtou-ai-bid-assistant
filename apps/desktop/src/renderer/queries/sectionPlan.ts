import { queryOptions } from "@tanstack/react-query";

export function sectionPlanOptions(
  projectId: string,
  chapterId: string,
  outlineConfirmationId?: string,
) {
  return queryOptions({
    queryKey: [
      "sectionDraft",
      projectId,
      chapterId,
      "plan",
      outlineConfirmationId,
    ] as const,
    queryFn: () => window.projects.readSectionPlan(projectId, chapterId),
    refetchOnMount: "always",
  });
}
