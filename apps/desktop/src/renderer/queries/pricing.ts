export const pricingOptions = (projectId: string) => ({
  staleTime: 0,
  queryKey: ["pricing", projectId] as const,
  queryFn: () => window.projects.readPricing(projectId),
});
