import type {
  SectionLengthRunStatus,
  SectionLengthTask,
} from "@chengtou/contracts";
import type { TaskRecord } from "./tasks";
import {
  sectionLengthDirectionLabel,
  sectionLengthRunMessage,
} from "./sectionLength";
import type { AiCallItem, TaskStatus } from "./viewModels";

const statusMap: Record<SectionLengthRunStatus, TaskStatus> = {
  running: "running",
  completed: "succeeded",
  failed: "failed",
  interrupted: "failed",
  input_changed: "failed",
  cancelled: "cancelled",
};

export function toLengthTaskRecord(task: SectionLengthTask): TaskRecord {
  const { id, projectId, projectName, chapterTitle, startedAt, finishedAt } =
    task;
  const status = statusMap[task.status];
  const detail = sectionLengthRunMessage(task);
  return {
    id: projectId + ":length:" + id,
    projectId,
    projectName,
    name: "小节字数调整",
    stage: task.model,
    detail: `${sectionLengthDirectionLabel(task.direction)} · ${chapterTitle}`,
    status,
    startedAt,
    finishedAt,
    aiCalls: 1,
    logs: [
      { at: startedAt, level: "info", message: "已登记字数调整请求。" },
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
    lengthTask: task,
  };
}

export function toLengthAiCall(task: SectionLengthTask): AiCallItem[] {
  if (task.elapsedMs === undefined) return [];
  return [
    {
      id: task.id,
      taskName: `${sectionLengthDirectionLabel(task.direction)} · ${task.chapterTitle}`,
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
