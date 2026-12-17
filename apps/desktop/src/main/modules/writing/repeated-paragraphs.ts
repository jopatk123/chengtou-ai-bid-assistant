import type { RepeatedParagraph } from "@chengtou/contracts";

/** 相同长段只展示一次，忽略空白差异，同节内的重复不算跨节。 */
export function repeatedParagraphs(
  sections: Map<string, string[]>,
): RepeatedParagraph[] {
  const groups = new Map<string, Set<string>>();
  for (const [chapterId, paragraphs] of sections) {
    for (const paragraph of paragraphs) {
      const key = paragraph.replace(/\s+/gu, "");
      if (key.length < 80) continue;
      const ids = groups.get(key) ?? new Set<string>();
      ids.add(chapterId);
      groups.set(key, ids);
    }
  }
  return Array.from(groups, ([text, ids]) => ({
    excerpt: text.slice(0, 80),
    chapterIds: [...ids],
  })).filter((item) => item.chapterIds.length > 1);
}
