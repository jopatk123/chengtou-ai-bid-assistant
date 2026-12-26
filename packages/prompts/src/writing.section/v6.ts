import type { PlanFigureMethod } from "@chengtou/contracts";
import {
  buildMessages as assembleMessages,
  citationRule,
  commonWritingRules,
} from "./v1";
import { bodyFormatRule, bodyLimitsRule, bodyRule, tableRule } from "./v2";
import { factRule } from "./v3";
import { figureRule } from "./v4";

export { examples as baseExamples } from "./v3";

export const promptId = "writing.section:v6";

export const knowledgeRule =
  "knowledgeIds 只填正文实际引用的知识片段编号，可以为空数组，不重复；不把编号写入正文，也不引用材料之外的知识。";

export const neighborRule =
  "材料 neighbors 是同一章内紧邻的前后两节：position 为 previous 或 next，带编号、标题，可能带正文首段 excerpt（可能被截断）。只用它衔接上下文、避免与相邻节重复，不要照抄 excerpt，不要在正文里复述相邻节的编号，也不要把相邻节写过的内容重复一遍。";

export const outputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["format", "body", "citationIds", "factIds", "knowledgeIds"],
  properties: {
    format: { type: "string", enum: ["markdown"] },
    body: { type: "string" },
    citationIds: { type: "array", items: { type: "string" } },
    factIds: { type: "array", items: { type: "string" } },
    knowledgeIds: { type: "array", items: { type: "string" } },
  },
} as const;

/** 系统提示随计划启用的生成方式变化；没有配图计划时与 v4 一样要求不用图片。 */
export function buildSystem(
  figureMethods: readonly PlanFigureMethod[],
): string {
  const planned = figureMethods.length > 0;
  return [
    ...commonWritingRules,
    "只返回一个 JSON 对象，含 format、body、citationIds、factIds 和 knowledgeIds。format 固定为 markdown。body 内换行必须转义为 JSON 的 \\n，不可在字符串中直接换行。",
    planned ? `${bodyFormatRule}${bodyLimitsRule}。` : bodyRule,
    tableRule,
    ...(planned ? [figureRule(figureMethods)] : []),
    ...(figureMethods.includes("ai_image")
      ? [
          "AI 配图格式示例（五行连续，使用全角冒号，图注和提示替换为实际内容，不加列表符号或加粗，前后各空一行）：\n图：工序示意图\n生成：ai_image\n尺寸：square\n适应：contain\n提示：主体；视角；环境；光线；风格；细节；禁止文字和标识",
        ]
      : []),
    citationRule,
    factRule,
    "材料中列出证书、报告、人员或车辆，不代表证明原件已核验或随标书提交。不得声称证书有效、附件已附、已装订、已验收或满足全部要求，除非事实逐项明确证明。未核实之处标【待核实】，不得把登记名称扩写为实测结果。",
    knowledgeRule,
    neighborRule,
  ].join("\n");
}

export function buildMessages(review: {
  materialJson: string;
  figureMethods: readonly PlanFigureMethod[];
}) {
  return assembleMessages(review, buildSystem(review.figureMethods));
}

export type SectionReply = {
  format: (typeof outputSchema.properties.format.enum)[number];
  body: string;
  citationIds: string[];
  factIds: string[];
  knowledgeIds: string[];
};

export type SectionReplyCheck =
  | { ok: true; reply: SectionReply }
  | {
      ok: false;
      reason: "schema" | "size" | "citation" | "fact" | "knowledge";
    };

const maxBodyLength = 100_000;
const maxIds = 64;

function aliases(
  values: readonly unknown[],
  known: ReadonlySet<string>,
): { ids: string[]; ok: boolean } {
  const remaining = new Set(known);
  const ids: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") return { ids: [], ok: false };
    if (!remaining.delete(value)) return { ids: [], ok: false };
    ids.push(value);
  }
  return { ids, ok: true };
}

/**
 * Shape and alias checks only. Call the app's Markdown/HTML validator next.
 * `knowledgeIds` 是可选声明：模型没给就按「未引用知识」处理，不记知识依赖。
 */
export function checkReply(
  value: unknown,
  citationAliases: readonly string[],
  factAliases: readonly string[],
  knowledgeAliases: readonly string[],
): SectionReplyCheck {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ok: false, reason: "schema" };
  const allowed = new Set<string>(outputSchema.required);
  if (!Object.keys(value).every((key) => allowed.has(key)))
    return { ok: false, reason: "schema" };
  if (
    !["format", "body", "citationIds", "factIds"].every((key) =>
      Object.hasOwn(value, key),
    )
  )
    return { ok: false, reason: "schema" };
  const { format, body, citationIds, factIds } = value as Record<
    string,
    unknown
  >;
  const knowledgeIds = Object.hasOwn(value, "knowledgeIds")
    ? (value as Record<string, unknown>).knowledgeIds
    : [];
  if (
    format !== outputSchema.properties.format.enum[0] ||
    typeof body !== "string" ||
    !Array.isArray(citationIds) ||
    !Array.isArray(factIds) ||
    !Array.isArray(knowledgeIds)
  )
    return { ok: false, reason: "schema" };
  if (body.length > maxBodyLength) return { ok: false, reason: "size" };
  if (!body.trim()) return { ok: false, reason: "schema" };
  if (!citationIds.length || citationIds.length > maxIds)
    return { ok: false, reason: "citation" };
  if (factIds.length > maxIds) return { ok: false, reason: "fact" };
  if (knowledgeIds.length > maxIds) return { ok: false, reason: "knowledge" };

  const citations = aliases(citationIds, new Set(citationAliases));
  if (!citations.ok) return { ok: false, reason: "citation" };
  const facts = aliases(factIds, new Set(factAliases));
  if (!facts.ok) return { ok: false, reason: "fact" };
  const knowledge = aliases(knowledgeIds, new Set(knowledgeAliases));
  if (!knowledge.ok) return { ok: false, reason: "knowledge" };
  return {
    ok: true,
    reply: {
      format,
      body,
      citationIds: citations.ids,
      factIds: facts.ids,
      knowledgeIds: knowledge.ids,
    },
  };
}

export const examples = [
  {
    format: "markdown",
    body: [
      "服务期限为十二个月。",
      "",
      "图：巡检与复核流程",
      "生成：mermaid",
      "尺寸：wide",
      "适应：contain",
      "提示：graph TD; A[巡检]-->B[复核]; B-->C[归档];",
      "",
      "巡检记录由复核人核对后归档。",
    ].join("\n"),
    citationIds: ["source-1", "source-2"],
    factIds: ["fact-1"],
    knowledgeIds: ["knowledge-1"],
  },
] as const;
