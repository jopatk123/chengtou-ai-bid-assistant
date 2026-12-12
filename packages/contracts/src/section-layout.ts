/** 版式检查的口径上限；超出只提示，不阻止保存或导出。 */
export const LAYOUT_LIMITS = {
  /** 图注建议不超过的字数。 */
  figureCaption: 60,
  /** 单段建议不超过的字数。 */
  paragraph: 500,
  /** A4 版心下建议不超过的表格列数；校验器允许到 12 列。 */
  tableColumns: 8,
} as const;

export type SectionLayoutIssueCode =
  | "figure_caption_empty"
  | "figure_caption_too_long"
  | "figure_over_quota"
  | "table_caption_empty"
  | "table_too_wide"
  | "paragraph_too_long";

/** 一条版式提示：按规则汇总命中个数，不逐个指出区块位置。 */
export interface SectionLayoutIssue {
  code: SectionLayoutIssueCode;
  /** 命中的区块个数。 */
  count: number;
  /** 面向写作者的说明。 */
  message: string;
}

/** 版式报告只覆盖单节已采用正文；候选与未采用内容不检查。 */
export type SectionLayoutReport =
  | { status: "no_body" }
  | {
      status: "ready";
      chapterId: string;
      chapterTitle: string;
      /** 正文待复核时仍出报告，但提示先复核再看版式。 */
      needsReview: boolean;
      /** 参与检查的区块个数。 */
      blocks: number;
      issues: SectionLayoutIssue[];
    };
