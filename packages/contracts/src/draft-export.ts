import type { SectionDraftCandidate } from "./section-draft";

export type DraftExportChapter =
  | {
      id: string;
      title: string;
      status: "ready";
      adoptedId: string;
      bodyVersionId?: string;
      paragraphs: string[];
      contentHtml?: string;
      source: SectionDraftCandidate["source"];
      sourceLabels?: string[];
    }
  | { id: string; title: string; status: "missing" | "stale" };

export interface TechnicalDraftSnapshot {
  format: "technical-draft-v1";
  projectName: string;
  scopeVersion: number;
  outlineConfirmationId: string;
  factConfirmationId: string;
  chapters: DraftExportChapter[];
}

export type DraftExportReview =
  | { status: "outline_required" | "fact_required" }
  | { status: "no_current_body"; chapters: DraftExportChapter[] }
  | { status: "ready"; reviewKey: string; snapshot: TechnicalDraftSnapshot };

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
