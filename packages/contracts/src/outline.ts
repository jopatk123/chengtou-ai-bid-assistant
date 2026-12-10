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
