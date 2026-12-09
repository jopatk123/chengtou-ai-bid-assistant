import { QueryClient, useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: Infinity, refetchOnWindowFocus: false, retry: false },
  },
});

export function useProjects() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: async () => (await dataSource()).listProjects(),
  });
}

export function useWorkbench(projectId: string) {
  return useQuery({
    queryKey: ["workbench", projectId],
    queryFn: async () => (await dataSource()).getWorkbench(projectId),
  });
}
