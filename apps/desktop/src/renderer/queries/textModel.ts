import type {
  SectionModelRunFailure,
  SectionModelRunSummary,
  TextModelFailure,
} from "@chengtou/contracts";

export const textModelSettingsKey = ["text-model-settings"];

export function sectionModelRunKey(projectId: string, chapterId: string) {
  return ["section-model-run", projectId, chapterId];
}

export const modelTransportMessages: Record<TextModelFailure, string> = {
  invalid_configuration: "当前模型配置无效。",
  cancelled: "连接测试已取消。",
  timeout: "模型响应超时。",
  network: "无法连接模型网关，请检查地址和网络。",
  http: "模型网关拒绝了请求。",
  response_limit: "模型响应超过大小上限。",
  invalid_response: "模型返回的格式与当前设置不符。",
  incomplete: "模型达到输出长度上限，回复被截断。",
  content_filter: "模型服务触发了内容过滤，未返回完整结果。",
};

/** 传输失败的说明在单节写作、字数调整和一致性识别中共用。 */
export function modelTransportMessage(failure: {
  reason: TextModelFailure;
  httpStatus?: number;
}): string {
  return (
    modelTransportMessages[failure.reason] +
    (failure.httpStatus ? ` HTTP ${failure.httpStatus}。` : "")
  );
}

export function modelFailureMessage(failure: SectionModelRunFailure): string {
  if (failure.phase === "transport") return modelTransportMessage(failure);
  if (failure.reason === "markup")
    return `候选第 ${failure.line} 行格式无效。可重新生成。`;
  if (failure.reason === "citation") return "候选引用了无效出处。可重新生成。";
  if (failure.reason === "fact") return "候选引用了无效事实编号。可重新生成。";
  if (failure.reason === "knowledge")
    return "候选引用了无效或重复的知识片段编号。可重新生成。";
  if (failure.reason === "missing_table")
    return "候选缺少本章计划要求的表格。可重新生成。";
  if (failure.reason === "unexpected_table")
    return "候选表格与本章计划不一致。可重新生成。";
  if (failure.reason === "figure_unplanned")
    return "候选写了本章计划之外的配图。可重新生成。";
  if (failure.reason === "figure_method")
    return "候选配图用了计划未允许的生成方式。可重新生成。";
  if (failure.reason === "figure_quota")
    return "候选配图数量超过本章计划上限。可重新生成。";
  if (failure.reason === "figure_bound")
    return "候选配图自带资源编号，资源编号由程序绑定。可重新生成。";
  if (failure.reason === "credential_echo")
    return "模型返回了凭据内容，本次候选已丢弃。";
  return "候选未通过格式校验。可重新生成。";
}

export function sectionModelRunMessage(run: SectionModelRunSummary): string {
  switch (run.status) {
    case "running":
      return "正在生成候选正文…";
    case "completed":
      return "候选已保存。";
    case "cancelled":
      return "本次生成已取消。";
    case "interrupted":
      return "上一次生成已中断。可再次核对材料后重试。";
    case "input_changed":
      return "生成过程中依据有变化。请重新核对材料。";
    case "failed":
      return run.failure
        ? modelFailureMessage(run.failure)
        : "候选未通过格式校验。可重新生成。";
  }
}
