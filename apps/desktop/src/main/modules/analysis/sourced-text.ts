import type {
  SourcedPassage,
  SourcedTextState,
  WorkingCopy,
} from "@chengtou/contracts";
import { readAnalysis } from "./analysis-results";
import { labeledFields } from "../facts/labeled-fields";
import type { SourceBlock } from "@chengtou/contracts";

/**
 * 判断一块文字是不是小节标题，并返回去掉编号与括注后的标题。
 *
 * 真实标书里「一、项目概况（采购标的）」「10.1投标文件的编制」都是普通段落而不是
 * 标题样式，只认 `kind === "heading"` 会漏掉整节内容。这里按排版特征兜一层：
 * 短、以编号开头、不以句末标点结尾，才当作标题。
 */
function sectionTitle(block: SourceBlock): string | undefined {
  const text = block.text.trim();
  if (!text || text.length > 40) return undefined;
  const headingLike =
    block.kind === "heading" ||
    (/^(?:第[零〇一二三四五六七八九十百千两\d]+[章节]|[一二三四五六七八九十]+[、.．]|[（(][一二三四五六七八九十]+[)）]|\d+(?:\.\d+)*[、.．\s])/u.test(
      text,
    ) &&
      !/[。；：]$/u.test(text));
  if (!headingLike) return undefined;
  return text
    .replace(
      /^(?:第[零〇一二三四五六七八九十百千两\d]+[章节]|[一二三四五六七八九十]+[、.．]|[（(][一二三四五六七八九十]+[)）]|\d+(?:\.\d+)*[、.．]?)\s*/u,
      "",
    )
    .replace(/[（(][^（()）]*[)）]\s*$/u, "")
    .trim();
}

/** 标题是否就是本节：允许带括注展开，例如「项目概况（采购标的）」。 */
function matchesLabel(title: string, label: string): boolean {
  return title === label || title.startsWith(label);
}

export function extractSourcedText(
  copy: WorkingCopy,
  labels: readonly string[],
  title: string,
  standalone?: (text: string) => string | undefined,
): SourcedPassage[] {
  const clauses: SourcedPassage[] = [];
  for (const file of copy.files) {
    let section: false | "standard" | "pdfChinese" = false;
    let previous = -1;
    for (const block of file.blocks) {
      if (previous + 1 !== block.ordinal) section = false;
      previous = block.ordinal;
      const chinese =
        block.page !== undefined &&
        /^[一二三四五六七八九十]+、/u.test(block.text.trim());
      // PDF 中编号条文也会被版式识别为标题。中文大节下的数字条款仍是本节内容。
      const nested =
        section === "pdfChinese" &&
        block.kind !== "table" &&
        /^(?:\d+[.、．]|[（(]\d+[）)])/u.test(block.text.trim());
      const standaloneText =
        block.kind !== "table" ? standalone?.(block.text) : undefined;
      const heading =
        nested || standaloneText ? undefined : sectionTitle(block);
      if (
        block.kind !== "table" &&
        labels.some(
          (label) =>
            block.text.trim().replace(/^[一二三四五六七八九十]+、\s*/u, "") ===
            label + "：",
        )
      ) {
        section = chinese ? "pdfChinese" : "standard";
        continue;
      }
      if (
        section === "pdfChinese" &&
        chinese &&
        /[:：]$/u.test(block.text.trim())
      ) {
        section = false;
        continue;
      }
      if (heading !== undefined) {
        if (labels.some((label) => matchesLabel(heading, label))) {
          section = chinese ? "pdfChinese" : "standard";
          continue;
        }
        // 括号编号是节内子项，继续收集；其余标题样式或编号小节都结束当前节。
        const subItem = /^[（(]/u.test(block.text.trim());
        if (!subItem || block.kind === "heading") {
          section = false;
          continue;
        }
      }
      const add = (text: string, row?: number) => {
        clauses.push({
          text,
          source: {
            fileId: file.id,
            generation: file.generation,
            ordinal: block.ordinal,
            block,
            row,
            label:
              `${file.name} · 第 ${file.generation} 代 · 块 ${block.ordinal}` +
              (row ? ` · 行 ${row}` : ""),
          },
        });
      };
      if (standaloneText && (!section || block.kind === "heading"))
        add(standaloneText);
      else if (section && (block.kind === "paragraph" || nested)) {
        for (const line of block.text.split(/\r?\n/u))
          if (line.trim()) add(line.trim());
      } else {
        for (const { value, row } of labeledFields(block, labels))
          add(value, row);
      }
    }
  }
  if (!clauses.length)
    throw new Error(`未提取到明确标注的${title}，请核对原文。`);
  return clauses;
}

export function readSourcedText(
  folder: string,
  itemKey: "projectOverview" | "responseFileRequirements",
): SourcedTextState {
  const { lockedVersion, result } = readAnalysis<SourcedPassage[]>(
    folder,
    itemKey,
  );
  return {
    lockedVersion,
    result: result && {
      version: result.version,
      scopeVersion: result.scopeVersion,
      manual: result.manual,
      userEdited: result.userEdited,
      clauses: result.payload ?? [],
      error: result.error,
    },
  };
}
