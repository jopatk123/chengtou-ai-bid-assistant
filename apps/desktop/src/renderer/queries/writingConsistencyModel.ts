import type {
  ConsistencyModelRunFailure,
  ConsistencyModelRunStatus,
  ConsistencyModelRunSummary,
  ConsistencyModelTask,
  RunConsistencyModelResult,
} from "@chengtou/contracts";
import { queryOptions } from "@tanstack/react-query";
import type { TaskRecord } from "./tasks";
import { modelTransportMessages } from "./textModel";
import type { AiCallItem, TaskStatus } from "./viewModels";

/** 键挂在 workbench 前缀下，正文、事实和解析变更时随既有失效一起刷新。 */
export function writingConsistencyModelOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "writingConsistencyModel"] as const,
    queryFn: () => window.projects.readConsistencyModel(projectId),
    refetchOnMount: "always" as const,
  });
}

export const consistencyModelProblems: Record<
  Exclude<RunConsistencyModelResult, { status: "stored" }>["status"],
  string
> = {
  outline_required: "请先确认当前一级目录。",
  no_sections:
    "没有可核对的正文：还没有已采用且未待复核的正文，或正文全部含敏感标注。",
  input_changed: "核对依据已有变化，请刷新后再发送。",
  settings_changed: "模型配置已有变化，请核对最新配置后再发送。",
  model_unavailable: "请先在设置中保存文本模型。",
  already_running: "已有一次 AI 补充识别正在运行。",
  invalid_request: "本次请求无效，请刷新后重试。",
  request_limit: "核对材料超出文本模型调用上限。",
  sensitive_material: "核对材料包含与当前凭据匹配的内容，请核对后重试。",
};

export function consistencyModelFailureMessage(
  failure: ConsistencyModelRunFailure,
): string {
  if (failure.phase === "transport")
    return (
      modelTransportMessages[failure.reason] +
      (failure.httpStatus ? ` HTTP ${failure.httpStatus}。` : "")
    );
  if (failure.reason === "chapter")
    return "模型指向了材料里没有的章节，本次结果已丢弃。可重新识别。";
  if (failure.reason === "subject")
    return "模型指向了台账里没有的主体，本次结果已丢弃。可重新识别。";
  if (failure.reason === "size")
    return "模型返回的内容超过大小上限，本次结果已丢弃。可重新识别。";
  if (failure.reason === "limit")
    return "模型返回的冲突超过条数上限，本次结果已丢弃。可重新识别。";
  if (failure.reason === "credential_echo")
    return "模型返回了凭据内容，本次结果已丢弃。";
  if (failure.reason === "sensitive_output")
    return "模型返回的内容含证件号、联系方式或财务信息，本次结果已丢弃。";
  return "模型返回的结果未通过格式校验。可重新识别。";
}

export function consistencyModelRunMessage(
  run: ConsistencyModelRunSummary,
): string {
  switch (run.status) {
    case "running":
      return "正在识别散文中的口径冲突…";
    case "completed":
      return "识别已完成，结果已逐条按材料复核。";
    case "cancelled":
      return "本次识别已取消。";
    case "interrupted":
      return "上一次识别已中断。可重新识别。";
    case "input_changed":
      return "识别过程中依据有变化。请刷新后重新识别。";
    case "failed":
      return run.failure
        ? consistencyModelFailureMessage(run.failure)
        : "模型返回的结果未通过格式校验。可重新识别。";
  }
}

const statusMap: Record<ConsistencyModelRunStatus, TaskStatus> = {
  running: "running",
  completed: "succeeded",
  failed: "failed",
  interrupted: "failed",
  input_changed: "failed",
  cancelled: "cancelled",
};

export function toConsistencyTaskRecord(
  task: ConsistencyModelTask,
): TaskRecord {
  const { id, projectId, projectName, startedAt, finishedAt } = task;
  const status = statusMap[task.status];
  const detail = consistencyModelRunMessage(task);
  return {
    id: projectId + ":consistency:" + id,
    projectId,
    projectName,
    name: "一致性 AI 识别",
    stage: task.model,
    detail: "全文台账与已采用正文",
    status,
    startedAt,
    finishedAt,
    aiCalls: 1,
    logs: [
      { at: startedAt, level: "info", message: "已登记一致性识别请求。" },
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
    consistencyTask: task,
  };
}

export function toConsistencyAiCall(task: ConsistencyModelTask): AiCallItem[] {
  if (task.elapsedMs === undefined) return [];
  return [
    {
      id: task.id,
      taskName: "一致性 AI 识别",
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
