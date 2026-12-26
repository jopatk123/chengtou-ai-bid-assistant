import type { SectionBatchBlocker, TenderKind } from "@chengtou/contracts";
import { periodNoun } from "@chengtou/contracts";

/** 同一句阻断说明在拟发送材料面板、批量面板和任务中心共用。 */
export const sectionBlockerMessages: Record<SectionBatchBlocker, string> = {
  outline_required: "请先确认一级目录。",
  outline_stale: "目录或评分映射已变化，旧材料已隐藏。",
  chapter_excluded: "此章不在当前确认的目录中。",
  fact_required: "请先确认服务期限。",
  fact_stale: "请先重新确认服务期限。",
  evidence_unavailable: "本章依据不可用，请核对评分和原文。",
  non_ai_chapter: "本章未选择 AI 写作，请在一级目录中核对内容模式。",
  plan_required: "先保存本章写作计划，再查看拟发送材料。",
  plan_stale: "先按新依据复核并保存写作计划。",
  source_excerpt_unavailable: "无法唯一定位摘录，请核对评分与期限出处。",
  requirements_incomplete:
    "技术要求的章节范围或评审项编号不完整，请核对原文与评分依据。",
  source_excerpt_limit: "本章原文摘录超出上限，未准备材料。",
  material_limit: "本章拟发送材料超出上限，未准备不完整的材料。",
  sensitive_material:
    "本章材料含明确标注的敏感信息，未准备材料。请检查写作重点及所用依据中的证件号、联系方式或财务信息。",
  request_limit: "本章请求超出文本模型调用上限。",
  already_running: "本章已有模型请求正在运行。",
  settings_changed: "模型配置已有变化，请核对最新配置后再发送。",
  model_unavailable: "请先在设置中保存文本模型。",
  invalid_request: "本次请求无效，请刷新后重试。",
  input_changed: "本章材料已有变化，请重新核对后再发送。",
};

export function sectionBlockerMessage(
  code: SectionBatchBlocker,
  kind: TenderKind = "service",
) {
  if (code === "fact_required") return `请先确认${periodNoun(kind)}。`;
  if (code === "fact_stale") return `请先重新确认${periodNoun(kind)}。`;
  return sectionBlockerMessages[code];
}
