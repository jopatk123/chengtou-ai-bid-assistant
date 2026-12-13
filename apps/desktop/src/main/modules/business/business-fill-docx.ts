/**
 * M2-02-06：以只读的 blank.docx 为基底，把已确认字段值写回底稿对应段落与表格单元格。
 *
 * 不做 XML 反序列化再序列化（会丢掉 Word 的兼容部件与命名空间声明），
 * 而是在原始 XML 上做一次外科式插入：原文件一个字节都不改，输出每次从
 * 空白底稿重新生成，因此重复回填结果一致（FR-BIZ-08）。
 */
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import JSZip from "jszip";
import type {
  BusinessDraftSnapshot,
  BusinessFilledDraftResult,
  BusinessFilledDraftSkip,
} from "@chengtou/contracts";
import { extractBlocks } from "../../infra/content/docx-blocks";
import { readFieldRows } from "../template/template-field-sidecar";
import { isBlankValue, tableCellContext } from "../template/template-scan";

/** 与 extractBlocks 的 ordinal 对齐的顶层块范围。 */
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
 * 枚举 `<w:body>` 的直接段落/表格块，序号与 `extractBlocks` 一致：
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

/** WordML 文本节点只需转义这五个字符；值一律作为纯文本，不解释标记。 */
export function escapeWordText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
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

/** 表格单元格内可写入位置；坐标与 extractBlocks.rows 一致。 */
export interface TableCellTarget {
  row: number;
  column: number;
  text: string;
  /** 首段 `</w:p>` 的绝对偏移，值插在它前面。 */
  insertAt: number;
  /** 首段内需清掉的占位 run（空单元格或只有下划线占位）。 */
  clearRuns: Array<{ start: number; end: number }>;
}

/**
 * 枚举表格里每个单元格的首段写入点。嵌套表用深度跳过；
 * 合并单元格仍按出现次序占列，与扫描时的矩形表口径一致。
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
        const first = firstParagraphWritePoint(xml, cellStart, cellEnd);
        if (first)
          cells.push({
            row,
            column,
            text: first.text,
            insertAt: first.insertAt,
            clearRuns: first.clearRuns,
          });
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
): {
  text: string;
  insertAt: number;
  clearRuns: Array<{ start: number; end: number }>;
} | null {
  const tag = new RegExp(TAG.source, "g");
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
    const clearRuns: Array<{ start: number; end: number }> = [];
    if (isBlankValue(text)) {
      const runTag = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>|<w:r(?:\s[^>]*)?\/>/g;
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

/** 原句归一：去掉空白与全角空格，容忍底稿里多打空格。 */
function compact(text: string): string {
  return text.replace(/[\s\u3000]/g, "");
}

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
      if (!template) throw new Error("还没有投标模版，请先导入商务底稿。");
      if (template.status !== "confirmed")
        throw new Error("字段清单尚未确认，请先确认字段清单。");
      blankPath = join(folder, template.blank_docx_path);
      version = Number(template.version);
      return readFieldRows(db, template.id);
    } finally {
      db.close();
    }
  })();
  if (!existsSync(blankPath))
    throw new Error("空白底稿不存在，请重新导入商务底稿。");

  const blank = readFileSync(blankPath);
  return await buildFromBlank(folder, version, blank, rows);
}

/** 拆出纯函数入口，便于用合成 DOCX 直接验证幂等与插入位置。 */
export async function buildFromBlank(
  folder: string,
  version: number,
  blank: Buffer,
  rows: ReturnType<typeof readFieldRows>,
): Promise<BusinessFilledDraftResult> {
  const chapters = readBusinessChapters(folder, version);
  const { output, filled, na, skipped } = await renderBusinessDraft(
    blank,
    rows,
    chapters,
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
) {
  const zip = await JSZip.loadAsync(blank);
  const document = zip.file("word/document.xml");
  if (!document) throw new Error("空白底稿缺少 word/document.xml。");
  const xml = await document.async("string");
  // mammoth 不为空段落出块，先按同一口径过滤，序号才与 chapters.json 对得上。
  const ranges = documentBlockRanges(xml)
    .filter(
      (range) => range.kind === "table" || rangeText(xml, range).trim() !== "",
    )
    .map((range, ordinal) => ({ ...range, ordinal }));
  const blocks = await extractBlocks(blank);
  if (ranges.length !== blocks.length)
    throw new Error("底稿块结构与 XML 不一致，拒绝回填以免写错位置。");

  const chapterAt = (ordinal: number) =>
    chapters.find(
      (chapter) => ordinal >= chapter.startBlock && ordinal < chapter.endBlock,
    )?.id;

  // 从后往前建索引，按文档顺序取出。留白字段也要占位，否则后面的值会串行。
  type WriteTarget = {
    insertAt: number;
    verify: string;
    clearRuns?: Array<{ start: number; end: number }>;
  };
  const positions = new Map<string, WriteTarget[]>();
  const positionKey = (chapter: string, context: string) =>
    JSON.stringify([chapter, context.trim()]);
  const pushTarget = (key: string, target: WriteTarget) => {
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
      pushTarget(positionKey(chapter, block.text), {
        insertAt: range.insertAt,
        verify: compact(block.text),
      });
      continue;
    }
    if (range.kind !== "table" || block.kind !== "table") continue;
    const tableRows = block.rows ?? [];
    if (tableRows.length < 2) continue;
    const header = tableRows[0];
    const cells = tableCellTargets(xml, range);
    // 与段落相同：从文档末尾往前登记，pop 时仍按扫描的从左到右、从上到下取。
    for (let cellIndex = cells.length - 1; cellIndex >= 0; cellIndex--) {
      const cell = cells[cellIndex];
      if (cell.row === 0) continue;
      const columnName = (header[cell.column] ?? "").trim();
      if (!columnName || !isBlankValue(cell.text)) continue;
      const expected = tableRows[cell.row]?.[cell.column] ?? "";
      if (!isBlankValue(expected)) continue;
      pushTarget(
        positionKey(chapter, tableCellContext(header, columnName, cell.row)),
        {
          insertAt: cell.insertAt,
          // 空单元格/占位符只按行列登记，不走段落原文核对。
          verify: "",
          clearRuns: cell.clearRuns,
        },
      );
    }
  }
  const insertions: Insertion[] = [];
  const skipped: BusinessFilledDraftSkip[] = [];
  let filled = 0;
  let na = 0;
  for (const row of rows) {
    const name = String(row.name ?? "");
    const fieldId = String(row.id);
    const status = String(row.status);
    const signature = row.signature === 1;
    const target = positions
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

    if (status !== "na" && row.kind === "attachment") {
      skipped.push({
        fieldId,
        name,
        reason: "底稿暂未嵌入附件，请人工核对并插入图片",
      });
      continue;
    }
    if (!target) {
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
    insertions.push({
      at: target.insertAt,
      xml: run(text),
      clearRuns: target.clearRuns,
    });
    if (status === "na") na++;
    else filled++;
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
  const output = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
  return { output, filled, na, skipped };
}
