import { readFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import type {
  ImportStyleTemplateResult,
  StyleTemplateConfig,
} from "@chengtou/contracts";
import JSZip from "jszip";
import { extractStyleTemplate } from "../../infra/openxml/style-extract";
import { BUILTIN_STYLE_TEMPLATES } from "./builtin-style-templates";
import { MAX_FIELD_LENGTH, MAX_NAME_LENGTH } from "./field-rules";
import { normalizeStyleTemplateConfig } from "./style-template-request";

const DOCUMENT_PART = "word/document.xml";
const STYLES_PART = "word/styles.xml";
const RELATIONSHIPS_PART = "word/_rels/document.xml.rels";
const HEADER_FOOTER_PART = /^word\/(?:header|footer)\d*\.xml$/;
const FALLBACK_NAME = "导入的样式模板";

async function partText(zip: JSZip, name: string): Promise<string> {
  const entry = zip.file(name);
  return entry ? entry.async("string") : "";
}

/** 页眉页脚文字超过字段上限时截断并提示，保证草稿能直接保存。 */
function boundedText(
  text: string | null,
  label: string,
  missing: string[],
): string | null {
  if (text === null || text.length <= MAX_FIELD_LENGTH) return text;
  missing.push(`${label}文字超过 ${MAX_FIELD_LENGTH} 字，已截断`);
  return text.slice(0, MAX_FIELD_LENGTH).replace(/[\uD800-\uDBFF]$/, "");
}

function draftName(path: string): string {
  const name = basename(path, extname(path)).trim();
  return (name || FALLBACK_NAME).slice(0, MAX_NAME_LENGTH);
}

/**
 * 从 Word 文件读出版式，作为待核对的草稿返回；草稿不直接入库，
 * 由用户在编辑对话框里确认后保存（FR-LIB-08）。
 * 读不到的项目沿用内置的「技术标通用」模板，并随草稿一并提示。
 */
export async function importStyleTemplateFromFile(
  path: string,
): Promise<ImportStyleTemplateResult> {
  if (extname(path).toLowerCase() !== ".docx")
    return { status: "unsupported", reason: "not_word" };
  try {
    return await readDraft(path);
  } catch {
    return { status: "unsupported", reason: "unreadable" };
  }
}

async function readDraft(path: string): Promise<ImportStyleTemplateResult> {
  const zip = await JSZip.loadAsync(await readFile(path));
  const document = await partText(zip, DOCUMENT_PART);
  if (!document.trim()) return { status: "unsupported", reason: "not_word" };

  const parts: Record<string, string> = {};
  for (const [name, entry] of Object.entries(zip.files)) {
    if (HEADER_FOOTER_PART.test(name))
      parts[basename(name)] = await entry.async("string");
  }
  const extracted = extractStyleTemplate(
    {
      document,
      styles: await partText(zip, STYLES_PART),
      relationships: await partText(zip, RELATIONSHIPS_PART),
      parts,
    },
    BUILTIN_STYLE_TEMPLATES[0].config,
  );

  const missing = [...extracted.missing];
  const { header, footer } = extracted.config;
  const config: StyleTemplateConfig = {
    ...extracted.config,
    header: { ...header, text: boundedText(header.text, "页眉", missing) },
    footer: { ...footer, text: boundedText(footer.text, "页脚", missing) },
  };
  // 提取结果按契约取值范围构造；这里再过一遍保存校验，入库的形状与手动保存一致。
  const normalized = normalizeStyleTemplateConfig(config);
  if (!normalized.ok) throw new Error("导入的样式配置不符合契约");
  return {
    status: "ready",
    draft: { name: draftName(path), config: normalized.value },
    missing,
  };
}
