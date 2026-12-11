import type {
  FactDraftRunFailure,
  FactDraftRunStatus,
  FactDraftRunSummary,
  FactDraftTask,
  RunFactDraftResult,
} from "@chengtou/contracts";
import { queryOptions } from "@tanstack/react-query";
import type { TaskRecord } from "./tasks";
import { modelTransportMessages } from "./textModel";
import type { AiCallItem, TaskStatus } from "./viewModels";

/** 键挂在 workbench 前缀下，目录、解析或事实表变更时随既有失效一起刷新。 */
export function factDraftOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "factDraft"] as const,
    queryFn: () => window.projects.readFactDraft(projectId),
    refetchOnMount: "always" as const,
  });
}

export const factDraftProblems: Record<
  Exclude<RunFactDraftResult, { status: "stored" }>["status"],
  string
> = {
  outline_required: "起草前需先完成一级目录确认。",
  input_changed: "起草依据已有变化，请刷新后再发送。",
  settings_changed: "模型配置已有变化，请核对最新配置后再发送。",
  model_unavailable: "请先在设置中保存文本模型。",
  already_running: "已有一次事实起草正在运行。",
  invalid_request: "本次请求无效，请刷新后重试。",
  request_limit: "起草材料超出文本模型调用上限。",
  sensitive_material: "起草材料包含与当前凭据匹配的内容，请核对后重试。",
};

export function factDraftFailureMessage(failure: FactDraftRunFailure): string {
  if (failure.phase === "transport")
    return (
      modelTransportMessages[failure.reason] +
      (failure.httpStatus ? ` HTTP ${failure.httpStatus}。` : "")
    );
  if (failure.reason === "size")
    return "模型返回的内容超过大小上限，本次结果已丢弃。可重新起草。";
  if (failure.reason === "limit")
    return "模型返回的候选超过条数上限，本次结果已丢弃。可重新起草。";
  if (failure.reason === "credential_echo")
    return "模型返回了凭据内容，本次结果已丢弃。";
  if (failure.reason === "sensitive_output")
    return "模型返回的内容含证件号、联系方式或财务信息，本次结果已丢弃。";
  return "模型返回的候选未通过格式校验。可重新起草。";
}

export function factDraftRunMessage(run: FactDraftRunSummary): string {
  switch (run.status) {
    case "running":
      return "正在起草事实候选…";
    case "completed":
      return "起草已完成，候选须采用后才进入事实表。";
    case "cancelled":
      return "本次起草已取消。";
    case "interrupted":
      return "上一次起草已中断。可重新起草。";
    case "input_changed":
      return "起草过程中依据有变化。请刷新后重新起草。";
    case "failed":
      return run.failure
        ? factDraftFailureMessage(run.failure)
        : "模型返回的候选未通过格式校验。可重新起草。";
  }
}

const statusMap: Record<FactDraftRunStatus, TaskStatus> = {
  running: "running",
  completed: "succeeded",
  failed: "failed",
  interrupted: "failed",
  input_changed: "failed",
  cancelled: "cancelled",
};

export function toDraftTaskRecord(task: FactDraftTask): TaskRecord {
  const { id, projectId, projectName, startedAt, finishedAt } = task;
  const status = statusMap[task.status];
  const detail = factDraftRunMessage(task);
  return {
    id: projectId + ":fact-draft:" + id,
    projectId,
    projectName,
    name: "事实起草",
    stage: task.model,
    detail: "招标要求与服务期限",
    status,
    startedAt,
    finishedAt,
    aiCalls: 1,
    logs: [
      { at: startedAt, level: "info", message: "已登记事实起草请求。" },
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
    draftTask: task,
  };
}

export function toDraftAiCall(task: FactDraftTask): AiCallItem[] {
  if (task.elapsedMs === undefined) return [];
  return [
    {
      id: task.id,
      taskName: "事实起草",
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
