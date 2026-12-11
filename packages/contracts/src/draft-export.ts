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

export interface DraftExportWarning {
  chapterId: string;
  title: string;
  /** 正文中的配图占位段落数；导出按占位保留，不阻止导出。 */
  figurePlaceholders: number;
}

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
