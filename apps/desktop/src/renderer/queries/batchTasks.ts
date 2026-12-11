import type { SectionBatchStatus, SectionBatchTask } from "@chengtou/contracts";
import { sectionBatchStatusLabel } from "./sectionBatch";
import type { TaskRecord } from "./tasks";
import type { TaskStatus } from "./viewModels";

const statusMap: Record<SectionBatchStatus, TaskStatus> = {
  running: "running",
  paused: "paused",
  completed: "succeeded",
  cancelled: "cancelled",
  interrupted: "failed",
};

export function toBatchTaskRecord(batchTask: SectionBatchTask): TaskRecord {
  const {
    id,
    projectId,
    projectName,
    status,
    model,
    concurrency,
    createdAt,
    updatedAt,
    total,
    finished,
    attempts,
  } = batchTask;
  const settled = status !== "running" && status !== "paused";
  return {
    id: `${projectId}:batch:${id}`,
    projectId,
    projectName,
    name: "批量写作",
    stage: model,
    detail: `已处理 ${finished}/${total} 节`,
    status: statusMap[status],
    ...(total > 0 && { progress: finished / total }),
    startedAt: createdAt,
    ...(settled && { finishedAt: updatedAt }),
    aiCalls: attempts,
    logs: [
      {
        at: createdAt,
        level: "info",
        message: `已登记批量请求，共 ${total} 节，同时最多 ${concurrency} 节。`,
      },
      ...(settled
        ? [
            {
              at: updatedAt,
              level:
                status === "completed" ? ("info" as const) : ("warn" as const),
              message: sectionBatchStatusLabel[status],
            },
          ]
        : []),
    ],
    batchTask,
  };
}
