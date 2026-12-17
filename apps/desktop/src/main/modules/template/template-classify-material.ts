import { readProbes } from "./template-discovery";
import { createHash } from "node:crypto";
import type {
  TemplateClassifyMaterial,
  TemplateFieldKind,
  TemplateFillBy,
  TemplateSummary,
} from "@chengtou/contracts";
import {
  buildMessages,
  maxContextChars,
  outputSchema,
} from "../../../../../../packages/prompts/src/template.classify/v1";

/** 材料上限按字节粗估：字段数一多就分批，不把整份底稿塞进一次调用。 */
const MAX_MATERIAL_BYTES = 192_000;
const MAX_INSTRUCTION = 80;

const FILL_BY: readonly TemplateFillBy[] = ["ai", "manual", "rule"];
const KIND: readonly TemplateFieldKind[] = [
  "text",
  "checkbox",
  "select",
  "attachment",
  "table",
];

export type ClassifyMaterialBlocked = {
  status: "blocked";
  reason: "template_required" | "field_required" | "material_limit";
};

export type ClassifyRequest = {
  status: "ready";
  reviewKey: string;
  materialJson: string;
  messages: ReturnType<typeof buildMessages>;
  fieldIds: Set<string>;
  materialBytes: number;
  data: TemplateClassifyMaterial;
};

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > maxContextChars
    ? flat.slice(0, maxContextChars) + "…"
    : flat;
}

/**
 * 准备字段分类材料。只发字段名、原句和章节标题：字段值、证件号、本机路径都不进材料。
 */
export function prepareClassifyMaterial(
  summary: TemplateSummary | null,
  folder?: string,
): ClassifyRequest | ClassifyMaterialBlocked {
  if (!summary) return { status: "blocked", reason: "template_required" };

  const chapterIds = new Set(summary.chapters.map((chapter) => chapter.id));
  const data: TemplateClassifyMaterial = {
    version: "template-classify-material:v1",
    chapters: summary.chapters.map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
    })),
    fields: summary.fields
      // 章节已被删除的字段不送检，避免模型给出无处安放的判断。
      .filter(
        (field) => field.status !== "na" && chapterIds.has(field.chapterId),
      )
      .map((field) => ({
        id: field.id,
        chapterId: field.chapterId,
        name: field.name,
        context: clip(field.context ?? ""),
      })),
  };
  if (folder) data.fields.push(...readProbes(folder, summary));
  if (!data.fields.length)
    return { status: "blocked", reason: "field_required" };

  const materialJson = JSON.stringify(data);
  const materialBytes = Buffer.byteLength(materialJson, "utf8");
  if (materialBytes > MAX_MATERIAL_BYTES)
    return { status: "blocked", reason: "material_limit" };

  return {
    status: "ready",
    reviewKey: createHash("sha256").update(materialJson).digest("hex"),
    materialJson,
    messages: buildMessages({ materialJson }),
    fieldIds: new Set(data.fields.map((field) => field.id)),
    materialBytes,
    data,
  };
}

export type ClassifySuggestion = {
  fieldId: string;
  fillBy: TemplateFillBy;
  kind: TemplateFieldKind;
  required: boolean;
  signature: boolean;
  discoveredName?: string;
  instruction?: string;
};

export type CheckedReply =
  | { status: "ready"; suggestions: ClassifySuggestion[] }
  | { status: "invalid"; reason: string };

function pick<T>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((candidate) => candidate === value);
}

/**
 * 校验模型回复：id 必须来自本次材料，枚举只接受契约里的值，
 * 同一条 id 不能出现两次。不合格整批作废，不部分落库。
 */
export function checkClassifyReply(
  content: string,
  fieldIds: Set<string>,
): CheckedReply {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { status: "invalid", reason: "not_json" };
  }
  if (typeof parsed !== "object" || parsed === null)
    return { status: "invalid", reason: "not_object" };
  const fields = (parsed as { fields?: unknown }).fields;
  if (!Array.isArray(fields)) return { status: "invalid", reason: "no_fields" };

  const seen = new Set<string>();
  const suggestions: ClassifySuggestion[] = [];
  for (const entry of fields) {
    if (typeof entry !== "object" || entry === null)
      return { status: "invalid", reason: "field_not_object" };
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== "string" || !fieldIds.has(item.id))
      return { status: "invalid", reason: "unknown_field" };
    if (seen.has(item.id))
      return { status: "invalid", reason: "duplicate_field" };
    seen.add(item.id);
    const fillBy = pick(item.fillBy, FILL_BY);
    const kind = pick(item.kind, KIND);
    if (!fillBy || !kind) return { status: "invalid", reason: "unknown_enum" };
    if (
      typeof item.required !== "boolean" ||
      typeof item.signature !== "boolean"
    )
      return { status: "invalid", reason: "invalid_flag" };
    const instruction =
      typeof item.instruction === "string" ? item.instruction.trim() : "";
    if (instruction.length > MAX_INSTRUCTION)
      return { status: "invalid", reason: "instruction_too_long" };
    suggestions.push({
      fieldId: item.id,
      ...(typeof item.discoveredName === "string" &&
      item.discoveredName.trim() &&
      item.discoveredName.length <= 40
        ? { discoveredName: item.discoveredName.trim() }
        : {}),
      // 签章位只能人工；模型标成 ai 时按契约纠正，不直接拒绝整批。
      fillBy: item.signature ? "manual" : fillBy,
      kind,
      required: item.required,
      signature: item.signature,
      ...(instruction ? { instruction } : {}),
    });
  }
  if (seen.size !== fieldIds.size)
    return { status: "invalid", reason: "missing_field" };
  return { status: "ready", suggestions };
}

export { outputSchema };

/** 每批仅携带涉及的章节，控制模型输出长度。 */
export function classifyBatches(data: TemplateClassifyMaterial) {
  const batches: TemplateClassifyMaterial[] = [];
  for (let i = 0; i < data.fields.length; i += 48) {
    const fields = data.fields.slice(i, i + 48);
    const chapters = data.chapters.filter((c) =>
      fields.some((f) => f.chapterId === c.id),
    );
    batches.push({ ...data, chapters, fields });
  }
  return batches;
}
export { buildMessages };
