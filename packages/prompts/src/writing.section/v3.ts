import {
  buildMessages as assembleMessages,
  citationRule,
  commonWritingRules,
} from "./v1";
import { bodyRule, tableRule } from "./v2";

export const promptId = "writing.section:v3";

export const factRule =
  "factIds 只填正文实际引用的事实编号，可以为空数组，不重复；不把编号写入正文，也不引用材料之外的事实。";

export const system = [
  ...commonWritingRules,
  "只返回一个 JSON 对象，含 format、body、citationIds 和 factIds。format 固定为 markdown。",
  bodyRule,
  tableRule,
  citationRule,
  factRule,
].join("\n");

export const outputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["format", "body", "citationIds", "factIds"],
  properties: {
    format: { type: "string", enum: ["markdown"] },
    body: { type: "string" },
    citationIds: { type: "array", items: { type: "string" } },
    factIds: { type: "array", items: { type: "string" } },
  },
} as const;

export function buildMessages(review: { materialJson: string }) {
  return assembleMessages(review, system);
}

export type SectionReply = {
  format: (typeof outputSchema.properties.format.enum)[number];
  body: string;
  citationIds: string[];
  factIds: string[];
};

export type SectionReplyCheck =
  | { ok: true; reply: SectionReply }
  | { ok: false; reason: "schema" | "size" | "citation" | "fact" };

const maxBodyLength = 100_000;
const maxIds = 64;

/** Shape and alias checks only. Call the app's Markdown/HTML validator next. */
export function checkReply(
  value: unknown,
  citationAliases: readonly string[],
  factAliases: readonly string[],
): SectionReplyCheck {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return { ok: false, reason: "schema" };
  const keys = outputSchema.required;
  if (
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))
  )
    return { ok: false, reason: "schema" };
  const { format, body, citationIds, factIds } = value as Record<
    string,
    unknown
  >;
  if (
    format !== outputSchema.properties.format.enum[0] ||
    typeof body !== "string" ||
    !Array.isArray(citationIds) ||
    !Array.isArray(factIds)
  )
    return { ok: false, reason: "schema" };
  if (body.length > maxBodyLength) return { ok: false, reason: "size" };
  if (!body.trim()) return { ok: false, reason: "schema" };
  if (!citationIds.length || citationIds.length > maxIds)
    return { ok: false, reason: "citation" };
  if (factIds.length > maxIds) return { ok: false, reason: "fact" };

  const knownCitations = new Set(citationAliases);
  const citations: string[] = [];
  for (const id of citationIds as unknown[]) {
    if (typeof id !== "string") return { ok: false, reason: "schema" };
    if (!knownCitations.delete(id)) return { ok: false, reason: "citation" };
    citations.push(id);
  }
  const knownFacts = new Set(factAliases);
  const facts: string[] = [];
  for (const id of factIds as unknown[]) {
    if (typeof id !== "string") return { ok: false, reason: "schema" };
    if (!knownFacts.delete(id)) return { ok: false, reason: "fact" };
    facts.push(id);
  }
  return {
    ok: true,
    reply: { format, body, citationIds: citations, factIds: facts },
  };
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
