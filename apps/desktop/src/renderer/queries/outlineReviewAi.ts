import type {
  OutlineReviewAiRunFailure,
  OutlineReviewAiRunStatus,
  OutlineReviewAiRunSummary,
  OutlineReviewAiTask,
  RunOutlineReviewAiResult,
} from "@chengtou/contracts";
import { queryOptions } from "@tanstack/react-query";
import type { TaskRecord } from "./tasks";
import { modelTransportMessages } from "./textModel";
import type { AiCallItem, TaskStatus } from "./viewModels";

/** 键挂在 workbench 前缀下，目录或子目录变更时随既有失效一起刷新。 */
export function outlineReviewAiOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "outlineReviewAi"] as const,
    queryFn: () => window.projects.readOutlineReviewAi(projectId),
    refetchOnMount: "always" as const,
  });
}

export const outlineReviewAiProblems: Record<
  Exclude<RunOutlineReviewAiResult, { status: "stored" }>["status"],
  string
> = {
  outline_required: "请先确认当前一级目录。",
  input_changed: "目录依据已有变化，请重新审核后再发送。",
  settings_changed: "模型配置已有变化，请核对最新配置后再发送。",
  model_unavailable: "请先在设置中保存文本模型。",
  already_running: "已有一次 AI 检查正在运行。",
  invalid_request: "本次请求无效，请刷新后重试。",
  request_limit: "目录内容超出文本模型调用上限。",
  sensitive_material: "目录内容包含与当前凭据匹配的内容，请核对后重试。",
};

export function outlineReviewAiFailureMessage(
  failure: OutlineReviewAiRunFailure,
): string {
  if (failure.phase === "transport")
    return (
      modelTransportMessages[failure.reason] +
      (failure.httpStatus ? ` HTTP ${failure.httpStatus}。` : "")
    );
  if (failure.reason === "node")
    return "AI 意见指向了不存在的章节，本次结果已丢弃。可重新检查。";
  if (failure.reason === "limit")
    return "AI 返回的意见超过条数上限，本次结果已丢弃。可重新检查。";
  if (failure.reason === "credential_echo")
    return "模型返回了凭据内容，本次结果已丢弃。";
  return "AI 返回的意见未通过格式校验。可重新检查。";
}

export function outlineReviewAiRunMessage(
  run: OutlineReviewAiRunSummary,
): string {
  switch (run.status) {
    case "running":
      return "正在运行 AI 检查…";
    case "completed":
      return "AI 检查已完成，意见已并入列表。";
    case "cancelled":
      return "本次 AI 检查已取消。";
    case "interrupted":
      return "上一次 AI 检查已中断。可重新检查。";
    case "input_changed":
      return "检查过程中目录依据有变化。请重新审核后再检查。";
    case "failed":
      return run.failure
        ? outlineReviewAiFailureMessage(run.failure)
        : "AI 返回的意见未通过格式校验。可重新检查。";
  }
}

const statusMap: Record<OutlineReviewAiRunStatus, TaskStatus> = {
  running: "running",
  completed: "succeeded",
  failed: "failed",
  interrupted: "failed",
  input_changed: "failed",
  cancelled: "cancelled",
};

export function toReviewTaskRecord(task: OutlineReviewAiTask): TaskRecord {
  const { id, projectId, projectName, startedAt, finishedAt } = task;
  const status = statusMap[task.status];
  const detail = outlineReviewAiRunMessage(task);
  return {
    id: projectId + ":review:" + id,
    projectId,
    projectName,
    name: "目录 AI 审核",
    stage: task.model,
    detail: "近义重复与专业结构",
    status,
    startedAt,
    finishedAt,
    aiCalls: 1,
    logs: [
      { at: startedAt, level: "info", message: "已登记目录 AI 检查请求。" },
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
    reviewTask: task,
  };
}

export function toReviewAiCall(task: OutlineReviewAiTask): AiCallItem[] {
  if (task.elapsedMs === undefined) return [];
  return [
    {
      id: task.id,
      taskName: "目录 AI 审核",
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
