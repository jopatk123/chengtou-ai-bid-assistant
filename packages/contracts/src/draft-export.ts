import type { SectionDraftCandidate } from "./section-draft";

type DraftChapterHeading = {
  id: string;
  title: string;
  number?: string;
  depth?: 1 | 2 | 3;
};

export type DraftExportChapter = DraftChapterHeading &
  (
    | {
        status: "ready";
        adoptedId: string;
        bodyVersionId?: string;
        paragraphs: string[];
        contentHtml?: string;
        source: SectionDraftCandidate["source"];
        sourceLabels?: string[];
      }
    | { status: "missing" | "stale" | "container" }
  );

export function draftChapterPending(chapter: DraftExportChapter) {
  return chapter.status === "missing" || chapter.status === "stale";
}

export interface TechnicalDraftSnapshot {
  format: "technical-draft-v1";
  projectName: string;
  scopeVersion: number;
  outlineConfirmationId: string;
  factConfirmationId: string;
  chapters: DraftExportChapter[];
}

export interface FigurePlaceholderWarning {
  kind: "figure_placeholder";
  chapterId: string;
  title: string;
  /** 正文中的配图占位段落数；导出按占位保留，不阻止导出。 */
  figurePlaceholders: number;
}

export interface UnverifiedFactWarning {
  kind: "unverified_fact";
  factId: string;
  /** 事实名，用于定位到事实表条目。 */
  label: string;
  /** 引用该补全值且会进入本次导出的章节标题。 */
  chapters: string[];
}

/** 草稿导出的问题清单：只提示并保留占位，不阻止导出。 */
export type DraftExportWarning =
  FigurePlaceholderWarning | UnverifiedFactWarning;

export type DraftExportReview =
  | { status: "outline_required" | "fact_required" }
  | { status: "no_current_body"; chapters: DraftExportChapter[] }
  | {
      status: "ready";
      reviewKey: string;
      snapshot: TechnicalDraftSnapshot;
      warnings: DraftExportWarning[];
    };

export interface FrozenDraftExport {
  id: string;
  frozenAt: string;
  snapshot: TechnicalDraftSnapshot;
}

export interface DraftExportFileSummary {
  id: string;
  fileName: string;
  publishedAt: string;
  pendingCount: number;
  isCurrent: boolean;
  fileStatus: "verified" | "missing" | "changed";
}

export interface DraftExportPageState {
  review: DraftExportReview;
  latest: DraftExportFileSummary | null;
}
