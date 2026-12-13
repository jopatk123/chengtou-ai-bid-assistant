export const ruleTablesOptions = (projectId: string) => ({
  staleTime: 0,
  queryKey: ["rule-tables", projectId] as const,
  queryFn: () => window.projects.readRuleTables(projectId),
});
