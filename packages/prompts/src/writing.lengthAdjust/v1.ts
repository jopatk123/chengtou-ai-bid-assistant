import {
  buildMessages as assembleMessages,
  citationRule,
  evidenceRule,
  materialDataRule,
} from "../writing.section/v1";
import { bodyRule, tableFormatRule } from "../writing.section/v2";

/** 回复与单节写作同构，形状与别名校验共用 `writing.section/v3`。 */
export {
  checkReply,
  outputSchema,
  type SectionReply,
  type SectionReplyCheck,
} from "../writing.section/v3";

export const promptId = "writing.lengthAdjust:v1";

/** 调整长度的通用规则；v2 起配图保留规则另行规定。 */
export const adjustRules = [
  "本次只在已采用正文的基础上调整长度，返回调整后的整节正文；不输出说明、对比、批注或删改标记。",
  "material.adjust.direction 为 expand 时补充材料能够支持的内容使正文变长；为 compress 时删去重复和次要表述使正文变短。",
  "material.adjust.targetWords 是目标字数，只作参考；调整后的字数必须与当前正文字数同向变化。",
  "保留原文里的事实、承诺、术语和评分口径；不新增材料之外的事实，不改写已确认的服务期限。",
  "原文有表格时保留一张表格，原文没有表格时不新增表格。",
].join("\n");

export const factRule =
  "factIds 只填调整后正文实际引用的事实编号，可以为空数组，不重复；不把编号写入正文，也不引用材料之外的事实。";

export const system = [
  "调整当前技术标一节已采用正文的长度，不起草商务内容，也不要重复章节标题。",
  materialDataRule,
  evidenceRule,
  "只返回一个 JSON 对象，含 format、body、citationIds 和 factIds。format 固定为 markdown。",
  bodyRule,
  adjustRules,
  tableFormatRule,
  citationRule,
  factRule,
].join("\n");

export function buildMessages(review: { materialJson: string }) {
  return assembleMessages(review, system);
}

export const examples = [
  {
    format: "markdown",
    body: [
      "服务期限为十二个月。",
      "",
      "表：巡检与复核记录",
      "| 环节 | 记录内容 |",
      "| --- | --- |",
      "| 巡检 | 记录巡检结果 |",
      "| 复核 | 核对异常处置记录 |",
    ].join("\n"),
    citationIds: ["source-1", "source-2"],
    factIds: ["fact-1"],
  },
] as const;
