import type {
  SectionModelRunStatus,
  SectionModelTask,
} from "@chengtou/contracts";
import type { TaskRecord } from "./tasks";
import type { TaskStatus } from "./viewModels";
import { sectionModelRunMessage } from "./textModel";

const statusMap: Record<SectionModelRunStatus, TaskStatus> = {
  running: "running",
  completed: "succeeded",
  failed: "failed",
  interrupted: "failed",
  input_changed: "failed",
  cancelled: "cancelled",
};

export function toTaskRecord(modelTask: SectionModelTask): TaskRecord {
  const { id, projectId, projectName, chapterTitle, startedAt, finishedAt } =
    modelTask;
  const status = statusMap[modelTask.status];
  const detail = sectionModelRunMessage(modelTask);
  return {
    id: projectId + ":" + id,
    projectId,
    projectName,
    name: "单节模型写作",
    stage: modelTask.model,
    detail: chapterTitle,
    status,
    startedAt,
    finishedAt,
    aiCalls: 1,
    logs: [
      { at: startedAt, level: "info", message: "已登记单节模型请求。" },
      ...(finishedAt
        ? [
            {
              at: finishedAt,
              level:
                status === "failed" ? ("warn" as const) : ("info" as const),
              message: detail,
            },
          ]
        : []),
    ],
    modelTask,
  };
}
