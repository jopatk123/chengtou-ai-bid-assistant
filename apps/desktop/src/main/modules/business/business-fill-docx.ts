import { smeHeading, declarationEdits } from "./sme-declaration";
import { businessExportFields } from "./business-proofs";
import { businessResponseXml, letterXml } from "./clause-word";
import { isClause, businessHeader } from "./business-clauses";
import {
  confirmedConstructionItems,
  constructionBoqLines,
  replaceConstructionBoqTables,
  type BoqLine,
} from "./construction-boq";
import { expandPersonnelTable } from "./personnel";
import { staleOwners } from "../dependencies/dependency";
import {
  paragraphSlots,
  type ParagraphSlot,
} from "../template/paragraph-slots";
import {
  lastDrawingId,
  imageRelationships,
  openRelationships,
} from "./word-images";
/**
 * M2-02-06：以只读的 blank.docx 为基底，把已确认字段值写回底稿对应段落与表格单元格。
 *
 * 不做 XML 反序列化再序列化（会丢掉 Word 的兼容部件与命名空间声明），
 * 而是在原始 XML 上做一次外科式插入：原文件一个字节都不改，输出每次从
 * 空白底稿重新生成，因此重复回填结果一致（FR-BIZ-08）。
 */
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import JSZip from "jszip";
import type {
  BusinessDraftSnapshot,
  BusinessFilledDraftResult,
  BusinessFilledDraftSkip,
} from "@chengtou/contracts";
import { draftEmbeddableImage } from "../export/draft-docx";
import { escapeWordText, wordNamespaces } from "../export/draft-word-ml";
import { extractTemplateBlocks } from "../../infra/content/docx-blocks";
import { libraryAssetPath } from "../library/assets";
import { libraryPath } from "../library/library-location";
import { readFieldRows } from "../template/template-field-sidecar";
import { isBlankValue, tableFieldSlots } from "../template/template-scan";
import { applyConstructionHeaderValues } from "../template/construction-format-docx";

/** 回填时可嵌入的资信库图片。 */
export type BusinessFillImage = {
  id: string;
  bytes: Buffer;
};

const EMU_PER_PIXEL = 9525;
/** 段内附件图默认不超过约 3 英寸宽；证件槽可放到约 5.4 英寸。 */
const ATTACHMENT_MAX_CX = 2_743_200;
const SLOT_MAX_CX = 5_200_000;
const SLOT_MAX_CY = 4_572_000;

/** 与 extractTemplateBlocks 的 ordinal 对齐的顶层块范围。 */
export interface DocumentBlockRange {
  ordinal: number;
  kind: "paragraph" | "table";
  start: number;
  end: number;
  /** paragraph 的 `</w:p>` 起始位置，值要插在它前面。 */
  insertAt: number;
}

const BODY_OPEN = /<w:body(?:\s[^>]*)?>/;
const BODY_CLOSE = "</w:body>";
const TAG = /<(\/?)([A-Za-z_][\w.:-]*)([^>]*)>/g;

/**
 * 枚举 `<w:body>` 的直接段落/表格块，序号与 `extractTemplateBlocks` 一致：
 * mammoth 把顶层段落转成 `<p>`/`<hN>`、表格转成 `<table>`，表格单元格里的
 * 嵌套段落不另成块，所以这里也用深度计数跳过嵌套的 `w:p`。
 */
export function documentBlockRanges(xml: string): DocumentBlockRange[] {
  const open = BODY_OPEN.exec(xml);
  if (!open) throw new Error("底稿缺少 w:body，无法定位回填位置。");
  const bodyEnd = xml.lastIndexOf(BODY_CLOSE);
  if (bodyEnd < 0) throw new Error("底稿 w:body 未闭合。");
  const start = open.index + open[0].length;
  const ranges: DocumentBlockRange[] = [];
  const tag = new RegExp(TAG.source, "g");
  tag.lastIndex = start;
  let depth = 0;
  let current: { kind: "paragraph" | "table"; start: number } | null = null;
  for (
    let match = tag.exec(xml);
    match && match.index < bodyEnd;
    match = tag.exec(xml)
  ) {
    const closing = match[1] === "/";
    const name = match[2];
    if (name !== "w:p" && name !== "w:tbl") continue;
    const selfClosing = match[3].trimEnd().endsWith("/");
    if (!closing) {
      if (depth === 0)
        current = {
          kind: name === "w:p" ? "paragraph" : "table",
          start: match.index,
        };
      depth++;
      if (selfClosing) {
        depth--;
        if (depth === 0 && current) {
          ranges.push({
            ordinal: ranges.length,
            ...current,
            end: match.index + match[0].length,
            insertAt: match.index + match[0].length,
          });
          current = null;
        }
      }
    } else {
      depth--;
      if (depth === 0 && current) {
        ranges.push({
          ordinal: ranges.length,
          ...current,
          end: match.index + match[0].length,
          insertAt:
            current.kind === "paragraph"
              ? match.index
              : match.index + match[0].length,
        });
        current = null;
      }
    }
  }
  if (depth !== 0) throw new Error("底稿 XML 标签不闭合，无法安全回填。");
  return ranges;
}

export { escapeWordText };

/** 空白底稿必须落在当前项目目录内，防止库路径被改后读到项目外文件。 */
export function resolveProjectFile(folder: string, relativePath: string) {
  const trimmed = relativePath.trim();
  if (!trimmed || isAbsolute(trimmed)) throw new Error("底稿路径无效。");
  const root = resolve(folder);
  const target = resolve(folder, trimmed);
  const rest = relative(root, target);
  if (!rest || rest.startsWith("..") || isAbsolute(rest))
    throw new Error("底稿路径超出项目目录。");
  return target;
}

function unescapeWordText(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(/&amp;/g, "&");
}

/** 读一个块范围里的可见文字，用来识别 mammoth 会跳过的空段落。 */
export function rangeText(xml: string, range: DocumentBlockRange): string {
  const slice = xml.slice(range.start, range.end);
  const texts = [...slice.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)];
  return texts.map((match) => unescapeWordText(match[1])).join("");
}

/** 表格单元格内可写入位置；坐标与 extractTemplateBlocks.rows 一致。 */
export interface TableCellTarget {
  row: number;
  column: number;
  text: string;
  amountPositions?: Map<string, number>;
  /** 首段 `</w:p>` 的绝对偏移，值插在它前面。 */
  insertAt: number;
  /** 首段内需清掉的占位文字（空单元格或只有下划线占位）。 */
  clearRuns: Array<{ start: number; end: number }>;
}

/**
 * 枚举表格里每个单元格的首段写入点。嵌套表用深度跳过；
 * 横向合并按 gridSpan 占列，纵向合并的延续格不写入。
 */
export function tableCellTargets(
  xml: string,
  range: Pick<DocumentBlockRange, "start" | "end">,
): TableCellTarget[] {
  const sliceStart = range.start;
  const sliceEnd = range.end;
  const tag = new RegExp(TAG.source, "g");
  tag.lastIndex = sliceStart;
  const cells: TableCellTarget[] = [];
  let row = -1;
  let column = -1;
  let rowDepth = 0;
  let cellDepth = 0;
  let cellStart = -1;
  let tblDepth = 0;
  for (
    let match = tag.exec(xml);
    match && match.index < sliceEnd;
    match = tag.exec(xml)
  ) {
    const closing = match[1] === "/";
    const name = match[2];
    const selfClosing = match[3].trimEnd().endsWith("/");
    if (name === "w:tbl") {
      if (!closing && !selfClosing) tblDepth++;
      else if (closing || selfClosing) tblDepth = Math.max(0, tblDepth - 1);
      continue;
    }
    // 只处理当前这张表，跳过嵌套表。
    if (tblDepth > 1) continue;
    if (name === "w:tr") {
      if (!closing && !selfClosing) {
        if (rowDepth === 0) {
          row++;
          column = -1;
        }
        rowDepth++;
      } else if (closing || selfClosing) {
        rowDepth = Math.max(0, rowDepth - 1);
      }
      continue;
    }
    if (name !== "w:tc" || rowDepth === 0) continue;
    if (!closing && !selfClosing) {
      if (cellDepth === 0) {
        column++;
        cellStart = match.index;
      }
      cellDepth++;
    } else if (closing || selfClosing) {
      cellDepth--;
      if (cellDepth === 0 && cellStart >= 0) {
        const cellEnd = match.index + match[0].length;
        const props =
          /<w:tcPr\b[^>]*>([\s\S]*?)<\/w:tcPr>/.exec(
            xml.slice(cellStart, cellEnd),
          )?.[1] ?? "";
        const width =
          Number(/<w:gridSpan\b[^>]*w:val=["'](\d+)["']/.exec(props)?.[1]) || 1;
        const merge = /<w:vMerge\b[^>]*>/.exec(props)?.[0];
        const first =
          merge && !/w:val=["']restart["']/.test(merge)
            ? null
            : firstParagraphWritePoint(xml, cellStart, cellEnd);
        if (first) {
          let amountPositions: Map<string, number> | undefined;
          if (compact(first.text) === "（大写金额）：") {
            const second = firstParagraphWritePoint(
              xml,
              first.insertAt + "</w:p>".length,
              cellEnd,
              true,
            );
            if (second && compact(second.text) === "（小写金额）：") {
              amountPositions = new Map();
              amountPositions.set(compact(first.text), first.insertAt);
              amountPositions.set(compact(second.text), second.insertAt);
            }
          }
          cells.push({
            amountPositions,
            row,
            column,
            text: first.text,
            insertAt: first.insertAt,
            clearRuns: first.clearRuns,
          });
        }
        column += width - 1;
        cellStart = -1;
      }
    }
  }
  return cells;
}

function firstParagraphWritePoint(
  xml: string,
  cellStart: number,
  cellEnd: number,
  skipEmpty = false,
): {
  text: string;
  insertAt: number;
  clearRuns: Array<{ start: number; end: number }>;
} | null {
  const tag = new RegExp(TAG.source, "g");
  // 含嵌套表或图片的格子在纯文本视图也可能是空白，不能当作占位符清除。
  if (
    /<w:(?:tbl|drawing|pict|object|fldChar|fldSimple)\b/.test(
      xml.slice(cellStart, cellEnd),
    )
  )
    return null;
  tag.lastIndex = cellStart;
  let depth = 0;
  let paragraphStart = -1;
  for (
    let match = tag.exec(xml);
    match && match.index < cellEnd;
    match = tag.exec(xml)
  ) {
    const closing = match[1] === "/";
    const name = match[2];
    if (name !== "w:p") continue;
    const selfClosing = match[3].trimEnd().endsWith("/");
    if (!closing) {
      // 自闭合空段没有插入点，继续找下一个段落。
      if (selfClosing) continue;
      if (depth === 0) paragraphStart = match.index;
      depth++;
      continue;
    }
    depth--;
    if (depth !== 0 || paragraphStart < 0) continue;
    const insertAt = match.index;
    const inner = xml.slice(paragraphStart, insertAt);
    const texts = [...inner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)];
    const text = texts.map((item) => unescapeWordText(item[1])).join("");
    if (skipEmpty && !text.trim()) continue;
    const clearRuns: Array<{ start: number; end: number }> = [];
    if (isBlankValue(text)) {
      const runTag = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g;
      for (let found = runTag.exec(inner); found; found = runTag.exec(inner))
        clearRuns.push({
          start: paragraphStart + found.index,
          end: paragraphStart + found.index + found[0].length,
        });
    }
    return { text, insertAt, clearRuns };
  }
  return null;
}

/** 追加一个 run；样式继承段落原有格式，不另建 pPr。 */
function run(text: string): string {
  return `<w:r><w:t xml:space="preserve">${escapeWordText(text)}</w:t></w:r>`;
}

function fitAttachment(
  widthPx: number,
  heightPx: number,
  maxCx = ATTACHMENT_MAX_CX,
  maxCy = SLOT_MAX_CY,
) {
  const width = widthPx * EMU_PER_PIXEL;
  const height = heightPx * EMU_PER_PIXEL;
  const scale = Math.min(1, maxCx / width, maxCy / height);
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

function isAttachmentSlotBlock(
  block: { kind?: string; rows?: string[][] } | undefined,
) {
  const rows = block?.rows;
  if (block?.kind !== "table" || rows?.length !== 1 || rows[0]?.length !== 1)
    return false;
  const text = rows[0][0]?.replace(/\s/g, "") ?? "";
  return text === "" || text === "（粘贴复印件）";
}

function attachmentSlotTarget(
  xml: string,
  range: DocumentBlockRange | undefined,
  block: { kind?: string; rows?: string[][] } | undefined,
): (TableCellTarget & { maxCy: number }) | null {
  if (!range || range.kind !== "table" || !isAttachmentSlotBlock(block))
    return null;
  const cells = tableCellTargets(xml, range);
  if (cells.length !== 1) return null;
  const twips = Number(
    /<w:trHeight\b[^>]*w:val="(\d+)"/.exec(
      xml.slice(range.start, range.end),
    )?.[1] ?? 0,
  );
  return {
    ...cells[0],
    maxCy: twips > 0 ? Math.round(twips * 635 * 0.9) : SLOT_MAX_CY,
  };
}

/** 页眉只按字段名精确取值，避免「投标人」命中「投标人地址」。 */
export function filledHeaderValue(
  rows: Record<string, string | number | null>[],
  names: string[],
) {
  const read = (row: Record<string, string | number | null>) => {
    if (row.status !== "filled" || row.kind === "attachment") return "";
    try {
      const parsed: unknown = JSON.parse(String(row.value_json ?? '""'));
      return typeof parsed === "string" ? parsed.trim() : "";
    } catch {
      return "";
    }
  };
  for (const name of names) {
    const exact = rows.find((row) => String(row.name) === name && read(row));
    if (exact) return read(exact);
  }
  return "";
}

function drawingXml(
  relationshipId: string,
  drawingId: number,
  width: number,
  height: number,
  name: string,
): string {
  const label = escapeWordText(name);
  return (
    `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${width}" cy="${height}"/>` +
    `<wp:docPr id="${drawingId}" name="${label}" descr="${label}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="${wordNamespaces.pic}">` +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${drawingId}" name="${label}" descr="${label}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relationshipId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
    `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  );
}

function ensureDrawingNamespaces(xml: string): string {
  const needed: Array<[string, string]> = [
    ["xmlns:r", wordNamespaces.r],
    ["xmlns:wp", wordNamespaces.wp],
    ["xmlns:a", wordNamespaces.a],
    ["xmlns:pic", wordNamespaces.pic],
  ];
  return xml.replace(/<w:document\b[^>]*>/, (tag) => {
    let next = tag;
    for (const [attr, uri] of needed) {
      if (!next.includes(`${attr}=`))
        next = `${next.slice(0, -1)} ${attr}="${uri}">`;
    }
    return next;
  });
}

export function parseImageIds(
  row: Record<string, string | number | null>,
): string[] {
  if (!row.image_ids_json) return [];
  try {
    const parsed: unknown = JSON.parse(String(row.image_ids_json));
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

/** 从资信库解析字段上的图片字节；路径异常或格式不可嵌入时跳过。 */
export function resolveLibraryImages(ids: string[]): BusinessFillImage[] {
  const file = libraryPath();
  if (!file || !ids.length || !existsSync(file)) return [];
  const images: BusinessFillImage[] = [];
  for (const id of ids) {
    const path = libraryAssetPath(file, id);
    if (!path || !existsSync(path)) continue;
    const bytes = readFileSync(path);
    if (!draftEmbeddableImage(bytes)) continue;
    images.push({ id, bytes });
  }
  return images;
}

/** 原句归一：去掉空白与全角空格，容忍底稿里多打空格。 */
function compact(text: string): string {
  return text.replace(/[\s\u3000]/g, "");
}

// 仅替换 w:t 内的提示文字，保留跨 run 的字体、书签和签章提示。
function inlineTarget(
  xml: string,
  range: DocumentBlockRange,
  slot: ParagraphSlot,
  includeSpace = false,
) {
  const spans: { start: number; end: number }[] = [];
  for (const node of xml
    .slice(range.start, range.end)
    .matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)) {
    const base = range.start + node.index + node[0].indexOf(">") + 1;
    for (const token of node[1].matchAll(
      /&(?:#\d+|amp|lt|gt|quot|apos);|./gs,
    )) {
      const visible = includeSpace
        ? unescapeWordText(token[0])
        : compact(unescapeWordText(token[0]));
      for (let i = 0; i < visible.length; i++)
        spans.push({
          start: base + token.index,
          end: base + token.index + token[0].length,
        });
    }
  }
  const anchor =
    slot.start === 0 && spans.length
      ? { end: spans[0].start }
      : spans[slot.start - 1];
  if (!anchor || slot.end > spans.length) return null;
  return {
    insertAt: anchor.end,
    inline: true,
    verify: "",
    clearRuns: spans.slice(slot.start, slot.end),
  };
}

type WriteTarget = {
  insertAt: number;
  verify: string;
  inline?: boolean;
  clearRuns?: Array<{ start: number; end: number }>;
  /** 段内附件图的合法 w:p 子层写入点；多槽无法归属时不设，保持跳过。 */
  drawingInsertAt?: number;
  /** 无证件槽时，把图写成题注后的居中段，避免与题注并排绕排。 */
  drawingAsParagraph?: boolean;
  /** 证件槽单元格里要清掉的「（粘贴复印件）」。 */
  slotClearRuns?: Array<{ start: number; end: number }>;
  /** 证件槽行高对应的图片高度上限（EMU）。 */
  slotMaxCy?: number;
};

interface Insertion {
  at: number;
  xml: string;
  clearRuns?: Array<{ start: number; end: number }>;
}

/**
 * 生成回填底稿。签章位、待处理、无法确定、找不到位置的字段一律留白并
 * 逐条给原因，不伪造值；不适用字段按导出口径写入「不适用（理由）」。
 */
export async function buildBusinessFilledDraft(
  folder: string,
): Promise<BusinessFilledDraftResult> {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  let blankPath: string;
  let version: number;
  let boqLines: BoqLine[] = [];
  const rows = (() => {
    try {
      db.exec("BEGIN");
      const template = db
        .prepare(
          `SELECT id,version,blank_docx_path,status FROM template
           ORDER BY version DESC LIMIT 1`,
        )
        .get() as
        | {
            id: string;
            version: number;
            blank_docx_path: string;
            status: string;
          }
        | undefined;
      if (!template) throw new Error("还没有投标模板，请先导入商务底稿。");
      if (template.status !== "confirmed")
        throw new Error("字段清单尚未确认，请先确认字段清单。");
      blankPath = resolveProjectFile(folder, template.blank_docx_path);
      version = Number(template.version);
      boqLines = constructionBoqLines(confirmedConstructionItems(db));
      return businessExportFields(
        db,
        template.id,
        new Set(staleOwners(db, "template_field")),
      );
    } finally {
      db.close();
    }
  })();
  if (!existsSync(blankPath))
    throw new Error("空白底稿不存在，请重新导入商务底稿。");

  const blank = readFileSync(blankPath);
  return await buildFromBlank(folder, version, blank, rows, boqLines);
}

/** 拆出纯函数入口，便于用合成 DOCX 直接验证幂等与插入位置。 */
export async function buildFromBlank(
  folder: string,
  version: number,
  blank: Buffer,
  rows: ReturnType<typeof readFieldRows>,
  boqLines: readonly BoqLine[] = [],
): Promise<BusinessFilledDraftResult> {
  const chapters = readBusinessChapters(folder, version);
  const { output, filled, na, skipped } = await renderBusinessDraft(
    blank,
    rows,
    chapters,
    resolveLibraryImages,
    true,
    boqLines,
  );
  const relative = join("template", `v${version}`, "filled.docx");
  const path = join(folder, relative);
  if (existsSync(path)) chmodSync(path, 0o600);
  writeFileSync(path, output, { mode: 0o600 });
  return { status: "written", path: relative, filled, na, skipped };
}

export function readBusinessChapters(
  folder: string,
  version: number,
): BusinessDraftSnapshot["chapters"] {
  return JSON.parse(
    readFileSync(
      join(folder, "template", `v${version}`, "chapters.json"),
      "utf8",
    ),
  );
}

/** 合册直接使用内存结果，不读取或覆盖用户另行生成的 filled.docx。 */
export async function renderBusinessDraft(
  blank: Buffer,
  rows: BusinessDraftSnapshot["fields"],
  chapters: BusinessDraftSnapshot["chapters"],
  resolveImages: (ids: string[]) => BusinessFillImage[] = resolveLibraryImages,
  standalone = false,
  boqLines: readonly BoqLine[] = [],
) {
  const zip = await JSZip.loadAsync(blank);
  const document = zip.file("word/document.xml");
  if (!document) throw new Error("空白底稿缺少 word/document.xml。");
  // 先补齐绘图命名空间，再算插入点，避免事后改根标签导致偏移错位。
  // Word 常把空单元格的唯一段落写成 <w:p/>。先展开再计偏移，保留段落属性。
  let xml = ensureDrawingNamespaces(await document.async("string")).replace(
    /<w:p(\s[^>]*?)?\/>/g,
    (_, attrs: string | undefined) => `<w:p${attrs ?? ""}></w:p>`,
  );
  // mammoth 不为空段落出块，先按同一口径过滤，序号才与 chapters.json 对得上。
  const indexRanges = () =>
    documentBlockRanges(xml)
      .filter(
        (range) =>
          range.kind === "table" || rangeText(xml, range).trim() !== "",
      )
      .map((range, ordinal) => ({ ...range, ordinal }));
  let ranges = indexRanges();
  const blocks = await extractTemplateBlocks(blank);
  if (ranges.length !== blocks.length)
    throw new Error("底稿块结构与 XML 不一致，拒绝回填以免写错位置。");

  const chapterAt = (ordinal: number) =>
    chapters.find(
      (chapter) => ordinal >= chapter.startBlock && ordinal < chapter.endBlock,
    )?.id;

  const proofs = rows.filter((row) => row.person_proofs);
  let teamTable = -1;
  if (proofs.length) {
    for (const [i, block] of blocks.entries()) {
      if (!block.rows || chapterAt(i) !== proofs[0].chapter_id) continue;
      const range = ranges[i];
      const expanded = expandPersonnelTable(
        xml.slice(range.start, range.end),
        block.rows,
        proofs.length,
      );
      if (!expanded) continue;
      teamTable = i;
      xml = xml.slice(0, range.start) + expanded + xml.slice(range.end);
      ranges = indexRanges();
      while (block.rows.length <= proofs.length)
        block.rows.push([String(block.rows.length), "", "", "", "", "", ""]);
      break;
    }
  }
  if (boqLines.length) {
    xml = replaceConstructionBoqTables(xml, boqLines);
    ranges = indexRanges();
  }

  // 从后往前建索引，按文档顺序取出。留白字段也要占位，否则后面的值会串行。
  const insertions: Insertion[] = [];
  let renderedClauses = false;
  const positions = new Map<string, (WriteTarget | null)[]>();
  const positionKey = (chapter: string, context: string) =>
    JSON.stringify([chapter, context.trim()]);
  const pushTarget = (key: string, target: WriteTarget | null) => {
    const group = positions.get(key) ?? [];
    group.push(target);
    positions.set(key, group);
  };
  for (let index = ranges.length - 1; index >= 0; index--) {
    const range = ranges[index];
    const block = blocks[index];
    const chapter = chapterAt(index);
    if (!chapter) continue;
    if (range.kind === "paragraph" && block.kind !== "table") {
      const slots = paragraphSlots(block.text);
      if (slots.length) {
        const verified = compact(rangeText(xml, range)) === compact(block.text);
        // 多槽无法把附件图明确归到某一空位，只给唯一槽补 drawing 写入点。
        for (const slot of slots) {
          const target = verified ? inlineTarget(xml, range, slot) : null;
          pushTarget(
            positionKey(chapter, slot.context),
            target && slots.length === 1
              ? { ...target, drawingInsertAt: range.insertAt }
              : target,
          );
        }
        continue;
      }
      const paste = attachmentSlotTarget(
        xml,
        ranges[index + 1],
        blocks[index + 1],
      );
      pushTarget(positionKey(chapter, block.text), {
        insertAt: range.insertAt,
        verify: compact(block.text),
        drawingInsertAt: paste?.insertAt ?? range.end,
        drawingAsParagraph: !paste,
        slotClearRuns: paste?.clearRuns,
        slotMaxCy: paste?.maxCy,
      });
      continue;
    }
    if (range.kind !== "table" || block.kind !== "table") continue;
    const columns = block.rows?.[0]?.join(" | ");
    const active = rows.filter(
      (r) => isClause(r) && r.chapter_id === chapter && r.form_lot,
    );
    if (!renderedClauses && columns === businessHeader && active.length) {
      const edit = businessResponseXml(
        xml.slice(range.start, range.end),
        block.rows ?? [],
        active,
        run,
      );
      if (edit) {
        const at = range.start + edit.offset;
        insertions.push({
          at,
          clearRuns: [{ start: at, end: range.start + edit.end }],
          xml: edit.body,
        });
        const letter = letterXml(rows, run);
        const last = chapters.find((c) => c.id === chapter)!.endBlock - 1;
        if (letter) insertions.push({ at: ranges[last].end, xml: letter });
        renderedClauses = true;
        continue;
      }
    }
    if (
      columns === "采购包 | 品目号 | 投标标的 | 数量 | 规格 | 来源地 | 备注" ||
      (standalone &&
        columns ===
          "采购包 | 品目号 | 技术和服务要求 | 投标响应 | 是否偏离及说明")
    ) {
      const form = rows.find((r) => r.form_lot);
      if (form && block.rows?.[1]?.[0] === "*" && block.rows[1][1] === "*-1") {
        const marks = [
          ...xml
            .slice(range.start, range.end)
            .matchAll(/<w:t(?:\s[^>]*)?>(\*(?:-1)?)<\/w:t>/gu),
        ];
        if (marks.length === 2 && marks[0][1] === "*" && marks[1][1] === "*-1")
          marks.forEach((m, i) => {
            const at = range.start + m.index + m[0].indexOf(">") + 1;
            insertions.push({
              at,
              clearRuns: [{ start: at, end: at + m[1].length }],
              xml: escapeWordText(
                String(i ? form.form_item || "【待填写】" : form.form_lot),
              ),
            });
          });
      }
    }
    const cells = new Map(
      tableCellTargets(xml, range).map((cell) => [
        `${cell.row}:${cell.column}`,
        cell,
      ]),
    );
    for (const slot of tableFieldSlots(block.rows ?? []).reverse()) {
      const cell = cells.get(`${slot.row}:${slot.column}`);
      if (slot.amountLabel) {
        const insertAt = cell?.amountPositions?.get(slot.amountLabel);
        pushTarget(
          positionKey(chapter, slot.context),
          insertAt === undefined ? null : { insertAt, verify: "" },
        );
        continue;
      }
      pushTarget(
        positionKey(chapter, slot.context),
        cell && isBlankValue(cell.text)
          ? { insertAt: cell.insertAt, verify: "", clearRuns: cell.clearRuns }
          : null,
      );
    }
  }
  if (teamTable >= 0)
    for (const proof of proofs) {
      pushTarget(positionKey(String(proof.chapter_id), String(proof.context)), {
        insertAt: ranges[teamTable].end,
        verify: "",
      });
    }
  const skipped: BusinessFilledDraftSkip[] = [];
  const media: Array<{
    relationshipId: string;
    part: string;
    extension: string;
    contentType: string;
    bytes: Buffer;
  }> = [];
  let mediaIndex = 0;
  let drawingId = lastDrawingId(xml);
  const relsPath = "word/_rels/document.xml.rels";
  const relsFile = zip.file(relsPath);
  let rels = openRelationships((await relsFile?.async("string")) ?? "");
  const taken = imageRelationships(rels);
  let filled = 0;
  let na = 0;
  const annotated = new Set<number>();
  const appendices: string[] = [];
  const attachments = new Map<number, string[]>();
  for (const row of rows) {
    const name = String(row.name ?? "");
    const fieldId = String(row.id);
    const status = String(row.status);
    const signature = row.signature === 1;
    if (row.sme_values) {
      const headings = blocks.flatMap((b, i) =>
        chapterAt(i) === row.chapter_id && compact(b.text) === smeHeading
          ? [i]
          : [],
      );
      const first = headings[0];
      const edits =
        headings.length === 1 && chapterAt(first + 2) === row.chapter_id
          ? declarationEdits(
              compact(blocks[first + 1].text),
              compact(blocks[first + 2].text),
              String(row.sme_values),
            )
          : undefined;
      const changes: Insertion[] = [];
      for (const [offset, needle, value] of edits ?? []) {
        const range = ranges[first + offset];
        const text = compact(blocks[first + offset].text);
        if (
          range.kind !== "paragraph" ||
          compact(rangeText(xml, range)) !== text
        )
          break;
        const gap = /^(从业人员|营业收入为|资产总额为)(人|万元)$/u.exec(needle);
        const raw = rangeText(xml, range);
        const space = gap
          ? new RegExp(gap[1] + "(\\s+)" + gap[2], "u").exec(raw)
          : null;
        if (gap && !space) break;
        const start =
          space && gap ? space.index + gap[1].length : text.indexOf(needle);
        const target = inlineTarget(
          xml,
          range,
          {
            start,
            end: start + (space ? space[1].length : needle.length),
            context: text,
            name,
            signature: false,
          },
          !!space,
        );
        if (!target) break;
        changes.push({
          at: target.insertAt,
          xml: escapeWordText(value),
          clearRuns: target.clearRuns,
        });
      }
      if (edits && changes.length === edits.length) {
        insertions.push(...changes);
        filled++;
      } else
        skipped.push({
          fieldId,
          name,
          reason: "服务声明函格式不匹配，请核对原件",
        });
      continue;
    }
    if (row.chapter_exempt) {
      const chapter = chapters.find((c) => c.id === row.chapter_id);
      if (chapter && ranges[chapter.startBlock]) {
        const at = ranges[chapter.startBlock].end;
        if (!annotated.has(at))
          insertions.push({
            at,
            xml:
              "<w:p>" +
              run("本节不适用（" + String(row.na_reason) + "）") +
              "</w:p>",
          });
        annotated.add(at);
        na++;
        continue;
      }
    }
    if (renderedClauses && isClause(row) && row.form_lot) {
      if (status === "filled") filled++;
      else if (status === "na") na++;
      else skipped.push({ fieldId, name, reason: "请核对商务响应与偏离结论" });
      continue;
    }
    const section = row.proof_labels
      ? chapters.find((c) => c.id === row.chapter_id)
      : undefined;
    const anchor = section ? ranges[section.endBlock - 1]?.end : undefined;
    const target: WriteTarget | null | undefined =
      anchor != null
        ? { insertAt: anchor, verify: "" }
        : positions
            .get(positionKey(String(row.chapter_id), String(row.context ?? "")))
            ?.pop();
    if (
      status !== "na" &&
      (signature || status !== "filled" || !row.value_json)
    ) {
      skipped.push({
        fieldId,
        name,
        reason: signature
          ? "签章位留白，需人工盖章或签字"
          : status === "unresolved"
            ? String(row.unresolved_reason ?? "无法确定取值")
            : "尚未回填，等 AI 出候选或人工填入",
      });
      continue;
    }

    if (
      !target ||
      (target.inline &&
        row.kind === "attachment" &&
        status !== "na" &&
        target.drawingInsertAt == null)
    ) {
      skipped.push({
        fieldId,
        name,
        reason: "底稿里找不到对应的字段位置，需人工核对",
      });
      continue;
    }
    // 段落字段再核对 XML 可见文字，避免块抽取与原文漂移后写错位；
    // 表格空单元格的 verify 为空串，只依赖扫描时的行列坐标。
    if (target.verify !== "") {
      const matched = ranges.find(
        (range) => range.insertAt === target.insertAt,
      );
      if (!matched || compact(rangeText(xml, matched)) !== target.verify) {
        skipped.push({
          fieldId,
          name,
          reason: "底稿里找不到对应的字段位置，需人工核对",
        });
        continue;
      }
    }

    if (status !== "na" && row.kind === "attachment") {
      const ids = parseImageIds(row);
      const images = resolveImages(ids);
      if (
        !ids.length ||
        images.length !== ids.length ||
        images.some((image, index) => image.id !== ids[index])
      ) {
        skipped.push({
          fieldId,
          name,
          reason: "附件图片无法嵌入，请核对资信库原件",
        });
        continue;
      }
      const parts: string[] = [];
      for (const image of images) {
        const info = draftEmbeddableImage(image.bytes);
        if (!info) continue;
        const extension =
          info.format === "jpeg"
            ? "jpg"
            : info.format === "png"
              ? "png"
              : info.format;
        const contentType =
          info.format === "jpeg"
            ? "image/jpeg"
            : info.format === "png"
              ? "image/png"
              : info.format === "gif"
                ? "image/gif"
                : "image/bmp";
        do {
          mediaIndex++;
        } while (
          taken.has(`rIdFill${mediaIndex}`) ||
          zip.file(`word/media/fill-${mediaIndex}.${extension}`)
        );
        drawingId += 1;
        const relationshipId = `rIdFill${mediaIndex}`;
        const part = `media/fill-${mediaIndex}.${extension}`;
        const size = fitAttachment(
          info.width,
          info.height,
          target.drawingAsParagraph || target.slotClearRuns
            ? SLOT_MAX_CX
            : ATTACHMENT_MAX_CX,
          target.slotMaxCy ?? SLOT_MAX_CY,
        );
        media.push({
          relationshipId,
          part,
          extension,
          contentType,
          bytes: image.bytes,
        });
        parts.push(
          drawingXml(relationshipId, drawingId, size.width, size.height, name),
        );
      }
      if (parts.length !== ids.length) {
        skipped.push({
          fieldId,
          name,
          reason: "附件图片格式不能嵌入 Word",
        });
        continue;
      }
      if (row.proof_labels && anchor != null) {
        const labels: string[] = JSON.parse(String(row.proof_labels));
        const content = attachments.get(anchor) ?? [];
        const line = (text: string) =>
          "<w:p><w:pPr><w:keepNext/></w:pPr>" + run(text) + "</w:p>";
        content.push(line(name));
        if (row.proof_summary) content.push(line(String(row.proof_summary)));
        for (const [i, part] of parts.entries())
          content.push(line(labels[i]), "<w:p>" + part + "</w:p>");
        attachments.set(anchor, content);
        filled++;
        continue;
      }
      if (row.person_proofs) {
        const labels: string[] = JSON.parse(String(row.person_proofs));
        appendices.push(
          ...parts.map(
            (part, i) =>
              "<w:p><w:pPr><w:keepNext/></w:pPr>" +
              run(name + " · " + labels[i]) +
              "</w:p><w:p>" +
              part +
              "</w:p>",
          ),
        );
        filled++;
        continue;
      }
      insertions.push({
        at: target.drawingInsertAt ?? target.insertAt,
        xml: target.drawingAsParagraph
          ? `<w:p><w:pPr><w:jc w:val="center"/><w:keepNext/></w:pPr>${parts.join("")}</w:p>`
          : parts.join(""),
        clearRuns: target.slotClearRuns ?? target.clearRuns,
      });
      filled++;
      continue;
    }

    const text =
      status === "na"
        ? `不适用（${String(row.na_reason ?? "本项目不要求")}）`
        : (() => {
            try {
              const parsed: unknown = JSON.parse(String(row.value_json));
              return typeof parsed === "string" ? parsed : "";
            } catch {
              return "";
            }
          })();
    if (!text) {
      skipped.push({ fieldId, name, reason: "字段值不是可写入的文本" });
      continue;
    }
    // 同一处的全称和盖章可同时不适用，说明只插入一次。
    if (status === "na" && target.inline) {
      na++;
      if (annotated.has(target.insertAt)) continue;
      annotated.add(target.insertAt);
    }
    insertions.push({
      at: target.insertAt,
      xml: target.inline
        ? escapeWordText(
            text +
              (/^（所投采购包：（由投标人填写）$/u.test(
                compact(String(row.context)),
              )
                ? "）"
                : ""),
          )
        : run(text),
      clearRuns: target.clearRuns,
    });
    if (status !== "na") filled++;
    else if (!target.inline) na++;
  }

  for (const [at, content] of attachments)
    insertions.push({ at, xml: content.join("") });
  if (appendices.length) {
    // 保留承诺函的落款，避免把整组图片插到签章与人员表之间。
    let anchor = teamTable;
    for (const next of [teamTable + 1, teamTable + 2]) {
      if (proofs[0].person_layout !== "after-signature") break;
      if (
        chapterAt(next) !== chapterAt(teamTable) ||
        blocks[next]?.kind === "table" ||
        !/^(?:投标人名称|日期)[：:]/u.test(compact(blocks[next]?.text ?? ""))
      )
        break;
      anchor = next;
    }
    insertions.push({ at: ranges[anchor].end, xml: appendices.join("") });
  }
  // 从后往前清占位 run 再插入；后段改写不影响前段偏移。
  let next = xml;
  for (const insertion of [...insertions].sort((a, b) => b.at - a.at)) {
    let piece = next;
    let at = insertion.at;
    if (insertion.clearRuns?.length) {
      for (const span of [...insertion.clearRuns].sort(
        (left, right) => right.start - left.start,
      )) {
        piece = piece.slice(0, span.start) + piece.slice(span.end);
        const removed = span.end - span.start;
        if (span.end <= at) at -= removed;
        else if (span.start < at) at = span.start;
      }
    }
    next = piece.slice(0, at) + insertion.xml + piece.slice(at);
  }
  zip.file("word/document.xml", next, {
    date: document.date,
    createFolders: false,
  });
  const headerFile = zip.file("word/header1.xml");
  if (headerFile) {
    const headerXml = await headerFile.async("string");
    if (headerXml.includes("＿＿＿＿＿＿")) {
      zip.file(
        "word/header1.xml",
        applyConstructionHeaderValues(headerXml, {
          bidNo: filledHeaderValue(rows, ["招标编号", "项目编号"]),
          project: filledHeaderValue(rows, ["项目名称"]),
          bidder: filledHeaderValue(rows, ["投标人名称", "投标人"]),
        }),
        { date: headerFile.date, createFolders: false },
      );
    }
  }

  if (media.length) {
    const typesPath = "[Content_Types].xml";
    const typesFile = zip.file(typesPath);
    if (!relsFile || !typesFile)
      throw new Error("空白底稿缺少关系或内容类型部件，无法嵌入附件。");
    let types = await typesFile.async("string");
    for (const item of media) {
      zip.file(`word/${item.part}`, item.bytes, {
        date: document.date,
        createFolders: false,
      });
      if (!rels.includes(`Id="${item.relationshipId}"`))
        rels = rels.replace(
          "</Relationships>",
          `<Relationship Id="${item.relationshipId}" Type="${wordNamespaces.r}/image" Target="${item.part}"/></Relationships>`,
        );
      if (
        !types.includes(`Extension="${item.extension}"`) &&
        !types.includes(`Extension="${item.extension.toUpperCase()}"`)
      )
        types = types.replace(
          "</Types>",
          `<Default Extension="${item.extension}" ContentType="${item.contentType}"/></Types>`,
        );
    }
    zip.file(relsPath, rels, { date: relsFile.date, createFolders: false });
    zip.file(typesPath, types, { date: typesFile.date, createFolders: false });
  }

  const output = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
  return { output, filled, na, skipped };
}
