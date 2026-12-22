import type { SourceBlock } from "@chengtou/contracts";
import { scoreHeader } from "../../modules/outline/score-header";
import { equivalentIdeographs } from "./ideograph-equivalents";

/**
 * PDF 的版式重建：把带坐标的文字片段拼回行，再把行拼回段落与标题。
 *
 * PDF 没有段落和标题的语义，只能按坐标和排版特征推断。推断只做"够解析用"的程度：
 * 同一基线上相邻的片段是一行；行未满且下一行没有缩进时视为同一段；编号和
 * 「第 X 章」这类独占一行且较短的文字视为标题。判错的代价是出处定位粒度变粗，
 * 不会丢字，用户仍可在「招标原文」里逐块核对。
 */

export interface PdfTextItem {
  text: string;
  /** 片段左侧的横坐标，单位与 PDF 用户空间一致。 */
  x: number;
  /** 片段顶部的纵坐标，同页内自上而下递减。 */
  y: number;
  width: number;
  height: number;
}

export interface PdfLine {
  cells?: string[];
  text: string;
  x: number;
  right: number;
  y: number;
  height: number;
}

/** 同一基线容差：字体大小的量级内视为同一行。 */
const baselineTolerance = 2;
/** 汉字之间不加空格；只有两侧都是西文时才按间隙补空格。 */
const latin = /[A-Za-z0-9()[\]{}<>=/\\"',.;:%$#@!?&*+-]/;

/**
 * 康熙部首与兼容汉字归一。
 *
 * 部分 PDF（包括 Chromium 打印出来的）把汉字映射到「康熙部首」区（U+2E80–U+2FDF）
 * 或「兼容汉字」区（U+F900–U+FAFF），取出来是「第⼀章」「项⽬」这种看着像、比对
 * 不上的字：标段标题、解析字段、目录格式全都匹配失败。
 *
 * 先用等价表查（`Equivalent_Unified_Ideograph` 的权威对照），查不到再退回 NFKC
 * ——只管这两段，避免全角标点被顺手改成半角。
 */
export function canonicalIdeographs(text: string): string {
  if (!/[\u2e80-\u2fdf\uf900-\ufaff]|[\u{2f800}-\u{2fa1f}]/u.test(text))
    return text;
  let result = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const equivalent = equivalentIdeographs.get(code);
    if (equivalent !== undefined) {
      result += String.fromCodePoint(equivalent);
      continue;
    }
    const compatibility =
      (code >= 0x2e80 && code <= 0x2fdf) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0x2f800 && code <= 0x2fa1f);
    result += compatibility ? char.normalize("NFKC") : char;
  }
  return result;
}
/** 页脚、页码等重复行不进正文。 */
const pageNumberPatterns = [
  /^第\s*\d+\s*页\s*(?:[,，/]?\s*共\s*\d+\s*页)?$/u,
  /^\d+\s*\/\s*\d+$/u,
  /^[-—–_\s]*\d{1,4}[-—–_\s]*$/u,
];

const chapterHead = /^第[零〇一二三四五六七八九十百千两\d]+章/u;
const sectionHead = /^第[零〇一二三四五六七八九十百千两\d]+节/u;
const clauseHead = /^第[零〇一二三四五六七八九十百千两\d]+条/u;
// 标段标题要是标题块，导入步骤才能从原文产生标段候选（`bid-scopes`）。
const lotHead =
  /^(?:第[零〇一二三四五六七八九十百千两\d]+(?:标段|标包|分包)|标段[零〇一二三四五六七八九十百千两\d]+)/u;
const chineseNumbered = /^[一二三四五六七八九十]+[、.．]/u;
const chineseParen = /^[（(][一二三四五六七八九十]+[）)]/u;
const numericHead = /^(\d+(?:\.\d+){0,3})[、.．\s]/u;

export function isPageNumberLine(text: string): boolean {
  const value = text.trim();
  return pageNumberPatterns.some((pattern) => pattern.test(value));
}

export function headingLevel(text: string): number | undefined {
  const value = text.trim();
  if (!value || value.length > 40) return undefined;
  // 句子以句号、分号、冒号收尾时几乎都是正文，即使以编号开头。
  if (/[。；：]$/u.test(value)) return undefined;
  if (chapterHead.test(value)) return 1;
  if (lotHead.test(value)) return 2;
  if (sectionHead.test(value)) return 2;
  if (clauseHead.test(value)) return 3;
  if (chineseNumbered.test(value)) return 2;
  if (chineseParen.test(value)) return 3;
  const numeric = numericHead.exec(value);
  if (numeric) return Math.min(3, numeric[1].split(".").length);
  return undefined;
}

function joinFragments(items: PdfTextItem[]): string[] {
  const cells: string[] = [];
  let text = "";
  let previousRight = 0;
  for (const item of items) {
    const value = item.text;
    if (!value) continue;
    const gap = item.x - previousRight;
    const size = item.height || 1;
    if (text) {
      // 只按坐标的大间隙分列，单元格原有的空格不拆开。
      if (gap > 1.2 * size) {
        cells.push(text.trim());
        text = "";
      } else if (
        gap > 0.25 * size &&
        latin.test(text.at(-1) ?? "") &&
        latin.test(value.at(0) ?? "")
      )
        text += " ";
    }
    text += value;
    previousRight = item.x + item.width;
  }
  cells.push(text.trim());
  return cells;
}

/** 按基线把片段分行；同一行内按横坐标排序。 */
export function groupLines(items: PdfTextItem[]): PdfLine[] {
  const visible = items.filter((item) => item.text.trim());
  const sorted = [...visible].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfLine[] = [];
  let current: PdfTextItem[] = [];
  let baseline = Number.NaN;
  const flush = () => {
    if (!current.length) return;
    const ordered = [...current].sort((a, b) => a.x - b.x);
    const cells = joinFragments(ordered);
    lines.push({
      text: cells.join(" "),
      ...(cells.length > 1 ? { cells } : {}),
      x: ordered[0].x,
      right: Math.max(...ordered.map((item) => item.x + item.width)),
      y: baseline,
      height: Math.max(...ordered.map((item) => item.height || 0)),
    });
    current = [];
  };
  for (const item of sorted) {
    if (Number.isNaN(baseline)) baseline = item.y;
    else if (Math.abs(item.y - baseline) > baselineTolerance) {
      flush();
      baseline = item.y;
    }
    current.push(item);
  }
  flush();
  return lines;
}

function joinParagraphLines(parts: string[]): string {
  let text = "";
  for (const part of parts) {
    const value = part.trim();
    if (!value) continue;
    if (!text) text = value;
    else if (latin.test(text.at(-1) ?? "") && latin.test(value.at(0) ?? ""))
      text += " " + value;
    else text += value;
  }
  return text;
}

/** 仅重建有明确表头且连续等列的评分表，无法判定的行保留原文字。 */
function scoreRows(lines: PdfLine[], start: number): string[][] | undefined {
  const cells = lines[start].cells;
  if (!cells || cells.length < 3) return;
  const header = scoreHeader([cells]);
  if (!header || header.pointsCol < 0 || header.criterionCol < 0) return;
  const rows = [cells];
  for (let i = start + 1; i < lines.length; i++) {
    const next = lines[i].cells;
    if (!next || next.length !== cells.length || scoreHeader([next])) break;
    rows.push(next);
  }
  return rows.length > 1 ? rows : undefined;
}

/** 行 → 块。页脚页码丢弃，独占一行的编号或章名作为标题。 */
export function layoutBlocks(lines: PdfLine[], footerTop = 72): SourceBlock[] {
  const content = lines.filter(
    (line, index) =>
      line.text.trim() &&
      (!isPageNumberLine(line.text) ||
        // 正文中单独成行的金额、分值、年份不能当作页脚丢弃。
        ((index < lines.length - 1 || line.y > footerTop) &&
          /^\d{1,4}$/u.test(line.text.trim()))),
  );
  if (!content.length) return [];
  const bodyLeft = Math.min(...content.map((line) => line.x));
  const bodyRight = Math.max(...content.map((line) => line.right));
  const blocks: SourceBlock[] = [];
  let paragraph: string[] = [];
  let previous: PdfLine | undefined;
  const flush = () => {
    const text = joinParagraphLines(paragraph);
    paragraph = [];
    if (text) blocks.push({ ordinal: blocks.length, kind: "paragraph", text });
  };
  for (let i = 0; i < content.length; i++) {
    let line = content[i];
    // 封面项目名称常被强制换行，只有下一行紧接编号字段时才合并。
    const continuation = content[i + 1];
    if (
      /^项目名称[:：].{8,}$/u.test(line.text) &&
      continuation &&
      /^[\p{L}\d（）()·-]{1,32}$/u.test(continuation.text) &&
      /^项目编号[:：]/u.test(content[i + 2]?.text ?? "") &&
      Math.abs(line.height - continuation.height) < 1 &&
      line.y - continuation.y <= line.height * 2.5
    ) {
      line = { ...line, text: line.text + continuation.text };
      i++;
    }
    const rows = scoreRows(content, i);
    if (rows) {
      flush();
      blocks.push({
        ordinal: blocks.length,
        kind: "table",
        rows,
        text: rows.map((row) => row.join(" | ")).join("\n"),
      });
      i += rows.length - 1;
      previous = undefined;
      continue;
    }
    const level = headingLevel(line.text);
    if (level) {
      flush();
      blocks.push({
        ordinal: blocks.length,
        kind: "heading",
        level,
        text: line.text.trim(),
      });
      previous = line;
      continue;
    }
    const indent = line.x - bodyLeft;
    const wrapped =
      previous !== undefined &&
      previous.right >= bodyRight - 1.5 * Math.max(previous.height, 1);
    const gap = previous ? previous.y - line.y : 0;
    const sameParagraph =
      previous !== undefined &&
      wrapped &&
      indent <= 0.6 * Math.max(line.height, 1) &&
      gap > 0 &&
      gap <= 1.9 * Math.max(line.height, 1);
    if (!sameParagraph) flush();
    paragraph.push(line.text);
    previous = line;
  }
  flush();
  return blocks;
}
