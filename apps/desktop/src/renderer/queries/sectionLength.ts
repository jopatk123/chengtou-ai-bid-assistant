import type {
  AdjustSectionLengthResult,
  SectionLengthBlocker,
  SectionLengthDirection,
  SectionLengthRunFailure,
  SectionLengthRunSummary,
} from "@chengtou/contracts";
import { sectionBlockerMessages } from "./sectionBlockers";
import { modelTransportMessage } from "./textModel";

/** 键挂在 sectionDraft 前缀下：正文、计划和事实变化时随既有失效一起刷新。 */
export function sectionLengthAdjustKey(projectId: string, chapterId: string) {
  return ["sectionDraft", projectId, chapterId, "lengthAdjust"] as const;
}

export function sectionLengthMaterialKey(
  projectId: string,
  chapterId: string,
  direction: SectionLengthDirection,
) {
  return [
    "sectionDraft",
    projectId,
    chapterId,
    "lengthMaterial",
    direction,
  ] as const;
}

export const sectionLengthDirections: {
  direction: SectionLengthDirection;
  label: string;
}[] = [
  { direction: "expand", label: "扩写" },
  { direction: "compress", label: "压缩" },
];

export function sectionLengthDirectionLabel(
  direction: SectionLengthDirection,
): string {
  return direction === "expand" ? "扩写" : "压缩";
}

/** 字数调整多出的阻断都是「当前正文」不齐或无可调整余量，其余与批量写作共用同一句说明。 */
export const sectionLengthBlockerMessages: Record<
  SectionLengthBlocker,
  string
> = {
  ...sectionBlockerMessages,
  body_required: "本节尚无已采用正文，请先采用正文后再调整字数。",
  body_stale: "已采用正文待复核，请先复核后再调整字数。",
  response_table: "逐项响应表按原文保留全部行，请直接编辑表格内容。",
  length_unavailable: "当前正文已没有可压缩的余量，请改为扩写。",
};

export function lengthAdjustProblem(
  result: Exclude<AdjustSectionLengthResult, { status: "stored" }>,
): string {
  return result.status === "blocked"
    ? sectionLengthBlockerMessages[result.reason]
    : sectionBlockerMessages[result.status];
}

export function sectionLengthFailureMessage(
  failure: SectionLengthRunFailure,
): string {
  if (failure.phase === "transport") return modelTransportMessage(failure);
  if (failure.reason === "markup")
    return `候选第 ${failure.line} 行格式无效。可重新调整。`;
  if (failure.reason === "citation") return "候选引用了无效出处。可重新调整。";
  if (failure.reason === "fact") return "候选引用了无效事实编号。可重新调整。";
  if (failure.reason === "table_changed")
    return "候选改变了表格的有无。可重新调整。";
  if (failure.reason === "figure_changed")
    return "候选增删或改写了配图。可重新调整。";
  if (failure.reason === "length_direction")
    return "候选字数没有按要求变化。可重新调整。";
  if (failure.reason === "credential_echo")
    return "模型返回了凭据内容，本次候选已丢弃。";
  return "候选未通过格式校验。可重新调整。";
}

export function sectionLengthRunMessage(run: SectionLengthRunSummary): string {
  switch (run.status) {
    case "running":
      return "正在调整字数…";
    case "completed":
      return "调整后的候选已保存。";
    case "cancelled":
      return "本次调整已取消。";
    case "interrupted":
      return "上一次调整已中断。可再次核对材料后重试。";
    case "input_changed":
      return "调整过程中依据或当前正文有变化。请重新核对材料。";
    case "failed":
      return run.failure
        ? sectionLengthFailureMessage(run.failure)
        : "候选未通过格式校验。可重新调整。";
  }
}
