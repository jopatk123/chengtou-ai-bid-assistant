import type {
  AssetImageTask,
  ConsistencyModelTask,
  FactDraftTask,
  OutlineReviewAiTask,
  SectionBatchTask,
  SectionLengthTask,
  SectionModelTask,
  SourceConflictModelTask,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  lengthTask?: SectionLengthTask;
  batchTask?: SectionBatchTask;
  reviewTask?: OutlineReviewAiTask;
  draftTask?: FactDraftTask;
  consistencyTask?: ConsistencyModelTask;
  conflictTask?: SourceConflictModelTask;
  imageTask?: AssetImageTask;
};

export function useTaskCenter() {
  return useQuery({
    queryKey: ["tasks"],
    queryFn: async () => (await dataSource()).listTasks(),
    refetchOnMount: "always",
    refetchInterval(query) {
      // 暂停的批量仍有在途请求，状态要继续刷新。
      return query.state.data?.some(
        ({
          modelTask,
          lengthTask,
          batchTask,
          reviewTask,
          draftTask,
          consistencyTask,
          conflictTask,
          imageTask,
        }) =>
          modelTask?.status === "running" ||
          lengthTask?.status === "running" ||
          batchTask?.status === "running" ||
          batchTask?.status === "paused" ||
          reviewTask?.status === "running" ||
          draftTask?.status === "running" ||
          consistencyTask?.status === "running" ||
          conflictTask?.status === "running" ||
          imageTask?.status === "running",
      )
        ? 1000
        : false;
    },
  });
}

/** 清理任务列表里已成功的记录；记录本身保留，章节和导出件仍可追溯。 */
export function useDismissFinishedTasks() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => window.projects.dismissFinishedTasks(),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["tasks"] }),
        client.invalidateQueries({ queryKey: ["workbench"] }),
      ]),
  });
}
