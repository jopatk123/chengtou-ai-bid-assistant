import type { SectionBatchTask, SectionModelTask } from "@chengtou/contracts";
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
  batchTask?: SectionBatchTask;
};

export function useTaskCenter() {
  return useQuery({
    queryKey: ["tasks"],
    queryFn: async () => (await dataSource()).listTasks(),
    refetchOnMount: "always",
    refetchInterval(query) {
      // 暂停的批量仍有在途请求，状态要继续刷新。
      return query.state.data?.some(
        ({ modelTask, batchTask }) =>
          modelTask?.status === "running" ||
          batchTask?.status === "running" ||
          batchTask?.status === "paused",
      )
        ? 1000
        : false;
    },
  });
}
