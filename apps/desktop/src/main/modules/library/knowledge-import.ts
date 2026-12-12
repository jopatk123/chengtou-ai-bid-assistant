import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import type { KnowledgeChunk } from "@chengtou/contracts";
import { extractBlocks } from "../../infra/content/docx-blocks";

const MAX_CHUNK_CHARS = 1200;
const MAX_CHUNK_BLOCKS = 16;

type SourceBlock = {
  ordinal: number;
  kind: "heading" | "paragraph" | "table";
  text: string;
  level: number | null;
  start: number;
  end: number;
  unit: "段" | "行";
};

export type KnowledgeChunkDraft = Omit<
  KnowledgeChunk,
  "documentId" | "version"
>;

export class KnowledgeImportError extends Error {
  constructor(readonly reason: "unsupported_file" | "unreadable" | "empty") {
    super(reason);
  }
}

function rangeLabel(start: number, end: number, unit: "段" | "行"): string {
  return start === end ? `第 ${start} ${unit}` : `第 ${start}–${end} ${unit}`;
}

function textBlocks(content: string, markdown: boolean): SourceBlock[] {
  const blocks: SourceBlock[] = [];
  let pending: string[] = [];
  let pendingStart = 0;
  let pendingEnd = 0;
  let offset = 1;
  const flush = () => {
    const text = pending.join("\n").trim();
    if (text)
      blocks.push({
        ordinal: blocks.length + 1,
        kind: "paragraph",
        text,
        level: null,
        start: pendingStart,
        end: pendingEnd,
        unit: "行",
      });
    pending = [];
  };
  for (const rawLine of content.replace(/^\uFEFF/, "").split(/\r\n?|\n/)) {
    const line = rawLine.trim();
    const heading = markdown && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!line || heading) flush();
    if (heading) {
      blocks.push({
        ordinal: blocks.length + 1,
        kind: "heading",
        text: heading[2],
        level: heading[1].length,
        start: offset,
        end: offset,
        unit: "行",
      });
    } else if (line) {
      if (!pending.length) pendingStart = offset;
      pending.push(rawLine);
      pendingEnd = offset;
    }
    offset += 1;
  }
  flush();
  return blocks;
}

async function docxBlocks(path: string): Promise<SourceBlock[]> {
  const blocks = await extractBlocks(await readFile(path));
  return blocks.map((block, index) => ({
    ordinal: index + 1,
    kind: block.kind,
    text: block.text,
    level: block.kind === "heading" ? (block.level ?? null) : null,
    start: index + 1,
    end: index + 1,
    unit: "段" as const,
  }));
}

function splitLongText(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_CHUNK_CHARS) {
    let cut = rest.lastIndexOf("\n", MAX_CHUNK_CHARS);
    if (cut < MAX_CHUNK_CHARS / 2) cut = MAX_CHUNK_CHARS;
    // 不在 UTF-16 代理对中间拆开扩展汉字。
    if (rest.charCodeAt(cut) >= 0xdc00 && rest.charCodeAt(cut) <= 0xdfff) cut--;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** 按标题归组并限制块大小；长段落拆块后仍保留同一条来源位置。 */
export function chunkKnowledgeBlocks(
  blocks: SourceBlock[],
): KnowledgeChunkDraft[] {
  const chunks: KnowledgeChunkDraft[] = [];
  let heading: string | null = null;
  let headingLevel: number | null = null;
  let parts: string[] = [];
  let chars = 0;
  let start: number | null = null;
  let end: number | null = null;
  let unit: "段" | "行" = "段";

  const flush = () => {
    if (parts.length && start !== null && end !== null) {
      chunks.push({
        ordinal: chunks.length + 1,
        heading,
        headingLevel,
        text: parts.join("\n"),
        location: rangeLabel(start, end, unit),
      });
    }
    parts = [];
    chars = 0;
    start = null;
    end = null;
  };

  for (const block of blocks) {
    if (block.kind === "heading") {
      flush();
      heading = block.text;
      headingLevel = block.level;
      continue;
    }
    if (
      parts.length &&
      (chars + block.text.length > MAX_CHUNK_CHARS ||
        parts.length >= MAX_CHUNK_BLOCKS)
    )
      flush();
    if (block.text.length > MAX_CHUNK_CHARS) {
      for (const text of splitLongText(block.text))
        chunks.push({
          ordinal: chunks.length + 1,
          heading,
          headingLevel,
          text,
          location: rangeLabel(block.start, block.end, block.unit),
        });
      continue;
    }
    unit = block.unit;
    start ??= block.start;
    end = block.end;
    parts.push(block.text);
    chars += block.text.length + 1;
  }
  flush();
  return chunks;
}

/** 读取 DOCX、Markdown 或纯文本；文件格式与内容错误统一映射为导入结果。 */
export async function extractKnowledgeChunks(
  path: string,
): Promise<KnowledgeChunkDraft[]> {
  const extension = extname(path).toLowerCase();
  if (![".docx", ".md", ".txt"].includes(extension))
    throw new KnowledgeImportError("unsupported_file");
  try {
    const blocks =
      extension === ".docx"
        ? await docxBlocks(path)
        : textBlocks(await readFile(path, "utf8"), extension === ".md");
    if (!blocks.length) throw new KnowledgeImportError("empty");
    const chunks = chunkKnowledgeBlocks(blocks);
    if (!chunks.length) throw new KnowledgeImportError("empty");
    return chunks;
  } catch (error) {
    if (error instanceof KnowledgeImportError) throw error;
    throw new KnowledgeImportError("unreadable");
  }
}
