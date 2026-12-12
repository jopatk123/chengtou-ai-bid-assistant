import { LAYOUT_LIMITS, type SectionLayoutIssue } from "@chengtou/contracts";
import type { SectionBodyBlock } from "@chengtou/contracts";

function chars(text: string): number {
  return Array.from(text).length;
}

/**
 * 单节版式检查（M1-05-12）：只看已校验通过的正文区块，按条汇总提示。
 * 这里不重复校验器已经拦下的结构问题（缺图注元素、非矩形表格、嵌套列表），
 * 只提示校验器允许、但排版上会让读者难受的写法。
 */
export function inspectSectionLayout(
  blocks: readonly SectionBodyBlock[],
  plan: { wantsImage: boolean; figureQuota: number } | null,
): SectionLayoutIssue[] {
  const issues: SectionLayoutIssue[] = [];
  const paragraphs = blocks.filter((block) => block.kind === "paragraph");
  const longParagraphs = paragraphs.filter(
    (block) => chars(block.text) > LAYOUT_LIMITS.paragraph,
  ).length;
  if (longParagraphs)
    issues.push({
      code: "paragraph_too_long",
      count: longParagraphs,
      message: `${longParagraphs} 段超过 ${LAYOUT_LIMITS.paragraph} 字，建议拆成多段。`,
    });

  const figures = blocks.filter((block) => block.kind === "figure");
  const emptyCaptions = figures.filter(({ caption }) => !caption.trim()).length;
  if (emptyCaptions)
    issues.push({
      code: "figure_caption_empty",
      count: emptyCaptions,
      message: `${emptyCaptions} 张配图没有图注，导出后读者无法按图引用。`,
    });
  const longCaptions = figures.filter(
    ({ caption }) => chars(caption.trim()) > LAYOUT_LIMITS.figureCaption,
  ).length;
  if (longCaptions)
    issues.push({
      code: "figure_caption_too_long",
      count: longCaptions,
      message: `${longCaptions} 条图注超过 ${LAYOUT_LIMITS.figureCaption} 字，建议只写图名或一句说明。`,
    });
  // 计划没启用配图时配额是 0，正文却插了图同样要提示；没有计划记录时不比配额。
  const quota = plan?.figureQuota ?? 0;
  if (plan && figures.length > quota)
    issues.push({
      code: "figure_over_quota",
      count: figures.length - quota,
      message:
        quota === 0
          ? `正文用了 ${figures.length} 张配图，但计划未启用配图。`
          : `正文用了 ${figures.length} 张配图，超过计划最多 ${quota} 张。`,
    });

  const tables = blocks.filter((block) => block.kind === "table");
  const noCaption = tables.filter(({ caption }) => !caption.trim()).length;
  if (noCaption)
    issues.push({
      code: "table_caption_empty",
      count: noCaption,
      message: `${noCaption} 张表格没有表题，导出后无法在目录和正文里引用。`,
    });
  const wide = tables.filter(
    ({ headings }) => headings.length > LAYOUT_LIMITS.tableColumns,
  ).length;
  if (wide)
    issues.push({
      code: "table_too_wide",
      count: wide,
      message: `${wide} 张表格超过 ${LAYOUT_LIMITS.tableColumns} 列，按版心缩放后每列会很窄，建议拆分或精简列。`,
    });
  return issues;
}
