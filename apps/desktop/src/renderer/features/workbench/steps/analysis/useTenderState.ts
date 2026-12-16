import { useQuery } from "@tanstack/react-query";

export function useTenderState(id: string, scope: number | null) {
  return useQuery({
    queryKey: ["tender", id, scope],
    queryFn: () => window.projects.tenderState(id, scope!),
    enabled: !!scope,
    refetchOnMount: "always",
    refetchInterval: (q) => (q.state.data?.progress ? 1500 : false),
  });
}
