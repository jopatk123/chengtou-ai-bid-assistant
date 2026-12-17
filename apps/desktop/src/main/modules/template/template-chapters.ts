import type { SourceBlock, WritingOutlineNode } from "@chengtou/contracts";

/** 底稿里的一章：标题块到下一标题块之前。 */
export interface TemplateChapterRange {
  title: string;
  startBlock: number;
  endBlock: number;
}

/** 底稿第一个标题之前的内容（封面、目录、签署页）单独成章，字段往往就在这里。 */
export const PREAMBLE_TITLE = "封面与前置";

/**
 * 按标题块切章。没有标题时整份底稿算一章，用文件名兜底，避免出现空章节列表。
 * 块号是 0 基半开区间 `[startBlock, endBlock)`，与 `list-blocks` 的口径一致。
 */
export function chaptersFromBlocks(
  blocks: SourceBlock[],
  fallbackTitle: string,
): TemplateChapterRange[] {
  // 手工编号的表单通常没有 Word 标题样式。索引中同名的条目不重复切章。
  const manual =
    /^(?:封面格式|(?:[一二三四五六七八九十]+(?:、|[-－]\d+)|格式[一二三四五六七八九十\d]+[：:、]?).{1,32})$/;
  const indexed = new Set<string>();
  let inIndex = false;
  let agreement = false;
  const headings = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => {
      if (block.kind === "table") return false;
      const title = block.text.replace(/\s/g, "");
      if (title === "索引" || title === "目录") {
        inIndex = true;
        indexed.clear();
        return false;
      }
      if (inIndex && indexed.has(title)) inIndex = false;
      // 分包协议中的条款沿用“一、二、三、”编号，整份协议应一起确认。
      if (
        agreement &&
        /^[一二三四五六七八九十]+、(?:分包标的|分包合同金额占比|其他条款)$/.test(
          title,
        )
      )
        return false;
      if (block.kind === "heading") {
        agreement = title.includes("分包意向协议");
        inIndex = false;
        return true;
      }
      if (!manual.test(title) || /[，。；：:]/.test(title)) {
        if (inIndex && indexed.size) inIndex = false;
        return false;
      }
      if (inIndex) {
        indexed.add(title);
        return false;
      }
      agreement = title.includes("分包意向协议");
      return true;
    });
  if (!headings.length)
    return [{ title: fallbackTitle, startBlock: 0, endBlock: blocks.length }];

  const ranges: TemplateChapterRange[] = [];
  if (headings[0].index > 0)
    ranges.push({
      title: PREAMBLE_TITLE,
      startBlock: 0,
      endBlock: headings[0].index,
    });
  headings.forEach(({ block, index }, order) => {
    ranges.push({
      title: block.text.trim(),
      startBlock: index,
      endBlock:
        order + 1 < headings.length ? headings[order + 1].index : blocks.length,
    });
  });
  return ranges;
}

/** 去掉编号、章字和空白，只留下用来比对的标题文字。 */
export function normalizeHeading(title: string): string {
  return title
    .replace(/^第[一二三四五六七八九十百零〇\d]+[章节部分篇]\s*/, "")
    .replace(/^[（(]\s*[一二三四五六七八九十\d]+\s*[)）]\s*/, "")
    .replace(/^[一二三四五六七八九十百零〇]+[、．.]\s*/, "")
    .replace(/^\d+(?:\.\d+)*[、．.]?\s*/, "")
    .replace(/[\s\u3000]/g, "")
    .replace(/[:：]+$/, "")
    .trim();
}

/**
 * 把底稿章节对到写作目录。先找同名节点，再找互相包含的节点，
 * 都不中时返回 `null`，由调用方用 `draft:<序号>` 记成独立章节。
 */
export function matchOutlineChapter(
  title: string,
  nodes: Pick<WritingOutlineNode, "id" | "title">[],
): string | null {
  const target = normalizeHeading(title);
  if (!target) return null;
  const exact = nodes.find((node) => normalizeHeading(node.title) === target);
  if (exact) return exact.id;
  const loose = nodes.find((node) => {
    const candidate = normalizeHeading(node.title);
    return (
      candidate.length > 1 &&
      (candidate.includes(target) || target.includes(candidate))
    );
  });
  return loose?.id ?? null;
}
