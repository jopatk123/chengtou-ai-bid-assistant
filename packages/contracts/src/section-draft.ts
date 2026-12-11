import type { SectionBodyBlock } from "./section-body-blocks";
import type { SectionModelCandidate } from "./section-model-run";
import type { ServicePeriodFact } from "./project-facts";

export type SectionDraftReview =
  | { status: "outline_required" | "fact_required" | "chapter_excluded" }
  | { status: "ready"; basisKey: string; chapterTitle: string };

type CandidateBase = {
  id: string;
  chapterId: string;
  chapterTitle: string;
  outlineConfirmationId: string;
  factConfirmationId: string;
  paragraphs: string[];
  source: ServicePeriodFact["source"];
  createdAt: string;
};

export type SectionDraftCandidate = CandidateBase &
  (
    | { origin: "local_service_period" }
    | {
        origin: "text_model";
        inputKey: string;
        modelRunId: string;
        model: string;
        markdown: string;
        contentHtml: string;
        citations: SectionModelCandidate["citations"];
      }
  );

export interface AdoptModelSectionRequest {
  candidateId: string;
  expectedBodyId: string | null;
}

export interface SectionBodyVersion {
  id: string;
  origin: "local_service_period" | "text_model" | "manual";
  paragraphs: string[];
  savedAt: string;
  contentHtml?: string;
  markdown?: string;
  blocks?: SectionBodyBlock[];
}

export type SectionBodyEditRequest = { expectedBodyId: string } & (
  | { paragraphs: string[]; markdown?: never }
  | { markdown: string; paragraphs?: never }
);

export interface AdoptedSectionDraft {
  id: string;
  adoptedAt: string;
  candidate: SectionDraftCandidate;
  body: SectionBodyVersion;
}

export interface SectionDraftState {
  review: SectionDraftReview;
  candidate: SectionDraftCandidate | null;
  adopted: AdoptedSectionDraft | null;
  candidateNeedsReview: boolean;
  adoptedNeedsReview: boolean;
}
