import type { ServicePeriodFact } from "./project-facts";

export type SectionDraftReview =
  | { status: "outline_required" | "fact_required" | "chapter_excluded" }
  | { status: "ready"; basisKey: string; chapterTitle: string };

export interface SectionDraftCandidate {
  id: string;
  chapterId: string;
  chapterTitle: string;
  origin: "local_service_period";
  outlineConfirmationId: string;
  factConfirmationId: string;
  paragraphs: string[];
  source: ServicePeriodFact["source"];
  createdAt: string;
}

export interface AdoptedSectionDraft {
  id: string;
  adoptedAt: string;
  candidate: SectionDraftCandidate;
}

export interface SectionDraftState {
  review: SectionDraftReview;
  candidate: SectionDraftCandidate | null;
  adopted: AdoptedSectionDraft | null;
  candidateNeedsReview: boolean;
  adoptedNeedsReview: boolean;
}
