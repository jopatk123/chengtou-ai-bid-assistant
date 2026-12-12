import type { DatabaseSync } from "node:sqlite";
import type {
  OutlineSelectionState,
  AdoptedSectionDraft,
  WritingOutlineNode,
} from "@chengtou/contracts";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { readSectionDraftFromDatabase } from "../../section-draft";

/** 单条相邻提要最多带多少字的正文首段：够模型衔接，不至于挤占本节的原文额度。 */
export const maxNeighborExcerptChars = 200;

/**
 * 相邻章节提要：同一章内按目录顺序紧邻的前一节和后一节。
 * 只带编号、标题和已采用正文的首段，页眉页脚式的内容不参与。
 */
export type SectionNeighborDigest = {
  position: "previous" | "next";
  number: string;
  title: string;
  /** 已采用正文的首段；未采用、待复核或含敏感标注时不出现。 */
  excerpt?: string;
  truncated?: boolean;
};

/** 只在本地读取，用于避免相邻章节写重复内容；不发送章节编号之外的定位信息。 */
export function readSectionNeighborDigests(
  db: DatabaseSync,
  chapterId: string,
  tree: WritingOutlineNode[],
  outline?: OutlineSelectionState,
): SectionNeighborDigest[] {
  const leaves = tree.filter(({ isLeaf }) => isLeaf);
  const index = leaves.findIndex(({ id }) => id === chapterId);
  if (index < 0) return [];
  const current = leaves[index];
  const digests: SectionNeighborDigest[] = [];
  for (const [offset, position] of [
    [-1, "previous"],
    [1, "next"],
  ] as const) {
    const neighbor = leaves[index + offset];
    // 跨章的邻居不取：读起来不相邻，塞进材料只会把无关内容带进来。
    if (!neighbor || neighbor.rootId !== current.rootId) continue;
    if (neighbor.needsReview) continue;
    if (containsLabeledSensitiveText(neighbor.title)) continue;
    const digest: SectionNeighborDigest = {
      position,
      number: neighbor.number,
      title: neighbor.title,
    };
    const draft = readSectionDraftFromDatabase(
      db,
      neighbor.id,
      outline,
      undefined,
      tree,
    );
    if (draft.adopted && !draft.adoptedNeedsReview) {
      const excerpt = firstParagraph(draft.adopted.body, neighbor.title);
      if (excerpt) Object.assign(digest, excerpt);
    }
    digests.push(digest);
  }
  return digests;
}

/** 模型及 Markdown 正文只取真正的段落，避免把表头或图注当成首段。 */
function firstParagraph(body: AdoptedSectionDraft["body"], title: string) {
  const paragraphs = body.blocks
    ? body.blocks
        .filter((block) => block.kind === "paragraph")
        .map((block) => block.text)
    : body.paragraphs;
  const paragraph = paragraphs.find((item) => item.trim())?.trim();
  if (!paragraph || containsLabeledSensitiveText([title, paragraph].join("\n")))
    return null;
  const chars = Array.from(paragraph);
  return chars.length > maxNeighborExcerptChars
    ? {
        excerpt: chars.slice(0, maxNeighborExcerptChars).join(""),
        truncated: true,
      }
    : { excerpt: paragraph };
}
