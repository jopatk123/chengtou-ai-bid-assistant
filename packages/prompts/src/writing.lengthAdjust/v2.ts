import {
  buildMessages as assembleMessages,
  citationRule,
  evidenceRule,
  materialDataRule,
} from "../writing.section/v1";
import {
  bodyFormatRule,
  bodyLimitsRule,
  tableFormatRule,
} from "../writing.section/v2";
import { adjustRules, factRule } from "./v1";

export {
  checkReply,
  examples,
  outputSchema,
  type SectionReply,
  type SectionReplyCheck,
} from "./v1";

export const promptId = "writing.lengthAdjust:v2";

/** 调整只改字数：配图逐块原样保留，程序按原样的签名核对。 */
export const figureRule =
  "当前正文里的配图块逐块原样保留：图注和「生成：」「尺寸：」「适应：」「提示：」「资源：」各行照抄不改，位置也不变；不增删配图块，不新写配图。";

export const system = [
  "调整当前技术标一节已采用正文的长度，不起草商务内容，也不要重复章节标题。",
  materialDataRule,
  evidenceRule,
  "只返回一个 JSON 对象，含 format、body、citationIds 和 factIds。format 固定为 markdown。",
  `${bodyFormatRule}${bodyLimitsRule}。`,
  adjustRules,
  tableFormatRule,
  figureRule,
  citationRule,
  factRule,
].join("\n");

export function buildMessages(review: { materialJson: string }) {
  return assembleMessages(review, system);
}
