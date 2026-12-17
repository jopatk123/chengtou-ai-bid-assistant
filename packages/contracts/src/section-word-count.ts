/** 全文字数统计（FR-WRT-06）。统计口径与单节一致，见 `section-text-length.ts`。 */
export type SectionWordCountStatus = "counted" | "stale" | "missing";

export interface SectionWordCount {
  chapterId: string;
  number: string;
  title: string;
  /** 已采用且未待复核的正文按统一口径统计的字数；其余情况为 null，不计入合计。 */
  words: number | null;
  /** 当前有效计划的目标字数；计划缺失或已待复核时为 null。 */
  targetWords: number | null;
  status: SectionWordCountStatus;
}

export interface RepeatedParagraph {
  excerpt: string;
  chapterIds: string[];
}
export interface WritingWordCountState {
  repeated?: RepeatedParagraph[];
  /** 按写作树顺序列出全部叶子小节；尚未确认目录时为空。 */
  sections: SectionWordCount[];
  totalWords: number;
  totalTargetWords: number;
}
