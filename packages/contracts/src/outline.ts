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
  candidateIds: string[];
}

export interface OutlineDraft {
  scopeVersion: number;
  analysisConfirmedAt: string;
  chapters: OutlineCandidate[];
  savedAt: string;
  needsReview: boolean;
}
