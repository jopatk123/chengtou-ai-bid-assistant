import type { SectionModelTask } from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";
import type { TaskItem } from "./viewModels";

export type TaskLogEntry = {
  at: string;
  level: "info" | "warn" | "error";
  message: string;
};

/** 任务中心的一条任务（FR-TSK-02、FR-TSK-05、FR-TSK-10）。 */
export type TaskRecord = TaskItem & {
  projectId: string;
  projectName: string;
  stage?: string;
  finishedAt?: string;
  aiCalls: number;
  logs: TaskLogEntry[];
  modelTask?: SectionModelTask;
};

export function useTaskCenter() {
  return useQuery({
    queryKey: ["tasks"],
    queryFn: async () => (await dataSource()).listTasks(),
    refetchOnMount: "always",
    refetchInterval(query) {
      return query.state.data?.some(
        ({ modelTask }) => modelTask?.status === "running",
      )
        ? 1000
        : false;
    },
  });
}
