import type {
  SectionModelRunStatus,
  SectionModelTask,
} from "@chengtou/contracts";
import type { TaskRecord } from "./tasks";
import type { AiCallItem, TaskStatus } from "./viewModels";
import { sectionModelRunMessage } from "./textModel";

/** 各运行记录表的状态取值相同，映射到任务列表的状态也相同。 */
export const runStatusMap: Record<SectionModelRunStatus, TaskStatus> = {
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
  const status = runStatusMap[modelTask.status];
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

export function toAiCall(task: SectionModelTask): AiCallItem[] {
  if (task.elapsedMs === undefined) return [];
  return [
    {
      id: task.id,
      taskName: task.chapterTitle,
      model: task.model,
      inputTokens: task.inputTokens,
      outputTokens: task.outputTokens,
      durationMs: task.elapsedMs,
      at: task.startedAt,
      ok: task.status === "completed",
      label:
        task.status === "input_changed"
          ? "待复核"
          : task.status === "cancelled"
            ? "已取消"
            : undefined,
    },
  ];
}
