import type {
  RunSourceConflictModelResult,
  SourceConflictModelRunFailure,
  SourceConflictModelRunStatus,
  SourceConflictModelRunSummary,
  SourceConflictModelTask,
} from "@chengtou/contracts";
import { queryOptions } from "@tanstack/react-query";
import type { TaskRecord } from "./tasks";
import { modelTransportMessage } from "./textModel";
import type { AiCallItem, TaskStatus } from "./viewModels";

/** 键挂在 workbench 前缀下，源文件、角色和补遗决议变更时随既有失效一起刷新。 */
export function sourceConflictModelOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "sourceConflictModel"] as const,
    queryFn: () => window.projects.readConflictModel(projectId),
    refetchOnMount: "always" as const,
  });
}

/** 拟发送材料的本机核对；打开发送确认后才读取。 */
export function sourceConflictModelMaterialOptions(projectId: string) {
  return queryOptions({
    queryKey: ["workbench", projectId, "sourceConflictModelMaterial"] as const,
    queryFn: () => window.projects.readConflictModelMaterial(projectId),
    staleTime: 0,
    refetchOnMount: "always" as const,
  });
}

export const conflictModelProblems: Record<
  Exclude<RunSourceConflictModelResult, { status: "stored" }>["status"],
  string
> = {
  sources_required: "请先转换招标文件原文。",
  no_addenda: "当前没有补遗或澄清文件。",
  nothing_to_review: "没有需要模型补充识别的补遗条款。",
  input_changed: "识别依据已有变化，请刷新后再发送。",
  settings_changed: "模型配置已有变化，请核对最新配置后再发送。",
  model_unavailable: "请先在设置中保存文本模型。",
  already_running: "已有一次 AI 补充识别正在运行。",
  invalid_request: "本次请求无效，请刷新后重试。",
  request_limit: "送检材料超出文本模型调用上限。",
  sensitive_material: "送检材料包含与当前凭据匹配的内容，请核对后重试。",
};

export function conflictModelFailureMessage(
  failure: SourceConflictModelRunFailure,
): string {
  if (failure.phase === "transport") return modelTransportMessage(failure);
  if (failure.reason === "addendum")
    return "模型指向了材料里没有的补遗条款，本次结果已丢弃。可重新识别。";
  if (failure.reason === "original")
    return "模型指向了材料里没有的原文块，本次结果已丢弃。可重新识别。";
  if (failure.reason === "size")
    return "模型返回的内容超过大小上限，本次结果已丢弃。可重新识别。";
  if (failure.reason === "limit")
    return "模型返回的条款超过条数上限，本次结果已丢弃。可重新识别。";
  if (failure.reason === "credential_echo")
    return "模型返回了凭据内容，本次结果已丢弃。";
  if (failure.reason === "sensitive_output")
    return "模型返回的内容含证件号、联系方式或财务信息，本次结果已丢弃。";
  return "模型返回的结果未通过格式校验。可重新识别。";
}

export function conflictModelRunMessage(
  run: SourceConflictModelRunSummary,
): string {
  switch (run.status) {
    case "running":
      return "正在识别补遗里的改动条款…";
    case "completed":
      return "识别已完成，结果已逐条按材料复核后并入对照清单。";
    case "cancelled":
      return "本次识别已取消。";
    case "interrupted":
      return "上一次识别已中断。可重新识别。";
    case "input_changed":
      return "识别过程中依据有变化。请刷新后重新识别。";
    case "failed":
      return run.failure
        ? conflictModelFailureMessage(run.failure)
        : "模型返回的结果未通过格式校验。可重新识别。";
  }
}

const statusMap: Record<SourceConflictModelRunStatus, TaskStatus> = {
  running: "running",
  completed: "succeeded",
  failed: "failed",
  interrupted: "failed",
  input_changed: "failed",
  cancelled: "cancelled",
};

export function toConflictTaskRecord(
  task: SourceConflictModelTask,
): TaskRecord {
  const { id, projectId, projectName, startedAt, finishedAt } = task;
  const status = statusMap[task.status];
  const detail = conflictModelRunMessage(task);
  return {
    id: projectId + ":conflict:" + id,
    projectId,
    projectName,
    name: "补遗冲突 AI 识别",
    stage: task.model,
    detail: "补遗与澄清原文",
    status,
    startedAt,
    finishedAt,
    aiCalls: 1,
    logs: [
      { at: startedAt, level: "info", message: "已登记补遗冲突识别请求。" },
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
    conflictTask: task,
  };
}

export function toConflictAiCall(task: SourceConflictModelTask): AiCallItem[] {
  if (task.elapsedMs === undefined) return [];
  return [
    {
      id: task.id,
      taskName: "补遗冲突 AI 识别",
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
