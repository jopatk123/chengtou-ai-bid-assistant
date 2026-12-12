import {
  CHAPTER_MODES_BY_ATTRIBUTE,
  chapterTakesScore,
  contentModeAllowed,
  defaultContentMode,
  type ChapterAttribute,
  type ContentMode,
  type OutlineDraftChapter,
} from "@chengtou/contracts";

/**
 * 一级目录草稿的编辑操作（FR-OUT-09）。
 *
 * 全部是数组变换：ID 不动，顺序即编号，改名只改 title。把这些放在纯函数里，
 * 界面只负责把结果交给自动保存，测试可以直接验证「排序和改名不改变 ID」。
 */

export function moveChapter(
  chapters: OutlineDraftChapter[],
  index: number,
  delta: -1 | 1,
): OutlineDraftChapter[] {
  const target = index + delta;
  if (index < 0 || index >= chapters.length) return chapters;
  if (target < 0 || target >= chapters.length) return chapters;
  const next = [...chapters];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** 拖动排序：把第 from 个移到第 to 个位置，其余顺延。 */
export function reorderChapter(
  chapters: OutlineDraftChapter[],
  from: number,
  to: number,
): OutlineDraftChapter[] {
  if (from === to) return chapters;
  if (from < 0 || from >= chapters.length) return chapters;
  const next = [...chapters];
  const [moved] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, moved);
  return next;
}

export function renameChapter(
  chapters: OutlineDraftChapter[],
  index: number,
  title: string,
): OutlineDraftChapter[] {
  if (index < 0 || index >= chapters.length) return chapters;
  return chapters.map((chapter, position) =>
    position === index ? { ...chapter, title } : chapter,
  );
}

export function setChapterNote(
  chapters: OutlineDraftChapter[],
  index: number,
  note: string,
): OutlineDraftChapter[] {
  if (index < 0 || index >= chapters.length) return chapters;
  return chapters.map((chapter, position) => {
    if (position !== index) return chapter;
    const trimmed = note.trim();
    if (!trimmed) {
      const next = { ...chapter };
      delete next.note;
      return next;
    }
    return { ...chapter, note: trimmed };
  });
}

/** 换属性时若原内容模式不合法，落到新属性的默认模式，而不是留下非法组合。 */
export function setChapterAttribute(
  chapters: OutlineDraftChapter[],
  index: number,
  attribute: ChapterAttribute,
): OutlineDraftChapter[] {
  if (index < 0 || index >= chapters.length) return chapters;
  return chapters.map((chapter, position) =>
    position === index
      ? {
          ...chapter,
          attribute,
          contentMode: contentModeAllowed(attribute, chapter.contentMode)
            ? chapter.contentMode
            : defaultContentMode(attribute),
        }
      : chapter,
  );
}

export function setChapterMode(
  chapters: OutlineDraftChapter[],
  index: number,
  contentMode: ContentMode,
): OutlineDraftChapter[] {
  if (index < 0 || index >= chapters.length) return chapters;
  if (!contentModeAllowed(chapters[index].attribute, contentMode))
    return chapters;
  return chapters.map((chapter, position) =>
    position === index ? { ...chapter, contentMode } : chapter,
  );
}

export function removeChapter(
  chapters: OutlineDraftChapter[],
  index: number,
): OutlineDraftChapter[] {
  if (index < 0 || index >= chapters.length) return chapters;
  return chapters.filter((_, position) => position !== index);
}

export function appendChapter(
  chapters: OutlineDraftChapter[],
  chapter: OutlineDraftChapter,
): OutlineDraftChapter[] {
  return [...chapters, chapter];
}

/** 某个属性允许的内容模式，用于筛选下拉项。 */
export function allowedModes(attribute: ChapterAttribute): ContentMode[] {
  return [...CHAPTER_MODES_BY_ATTRIBUTE[attribute]];
}

/** 章节能否挂技术评分：界面据此提示「不参与技术评分映射」。 */
export function participatesInScores(attribute: ChapterAttribute): boolean {
  return chapterTakesScore(attribute);
}
