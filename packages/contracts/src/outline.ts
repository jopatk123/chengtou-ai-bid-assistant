import type { InfoField } from "./project-info";

export interface OutlineCandidate {
  id: string;
  title: string;
  source: InfoField["source"] & { row?: number };
}

export interface SaveOutlineDraftRequest {
  scopeVersion: number;
  analysisConfirmedAt: string;
  analysisRevision: string;
  expectedVersion: number;
  candidateIds: string[];
}

export interface OutlineDraft {
  scopeVersion: number;
  analysisConfirmedAt: string;
  analysisRevision: string | null;
  version: number;
  chapters: OutlineCandidate[];
  savedAt: string;
  needsReview: boolean;
}

export type SaveOutlineDraftResult =
  { status: "saved" | "conflict"; draft: OutlineDraft } | { status: "failed" };

export type OutlineScoreDecision =
  | { kind: "chapter"; chapterId: string }
  | { kind: "not_applicable"; reason: string };

export interface SaveOutlineScoreMappingRequest {
  basisKey: string;
  scoreId: string;
  decision: OutlineScoreDecision | null;
}

export interface OutlineScoreMappings {
  basisKey: string;
  chapters: OutlineCandidate[];
  items: {
    scoreId: string;
    decision: OutlineScoreDecision | null;
    status: "mapped" | "unmapped" | "not_applicable" | "chapter_excluded";
  }[];
}

export interface OutlineSelectionBasis {
  scopeVersion: number;
  analysisRevision: string;
  chapters: OutlineCandidate[];
  coverage: OutlineScoreMappings["items"];
}

export interface OutlineSelectionReview extends OutlineSelectionBasis {
  reviewKey: string;
  blockingScoreIds: string[];
}

export interface OutlineSelectionConfirmation {
  id: string;
  confirmedAt: string;
  snapshot: OutlineSelectionBasis;
}

export interface OutlineSelectionState {
  review: OutlineSelectionReview | null;
  confirmation: OutlineSelectionConfirmation | null;
  needsReview: boolean;
}
