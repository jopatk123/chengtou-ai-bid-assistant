import type { ServicePeriodFact } from "./project-facts";
import type { SectionGenerationBlocker } from "./section-context";

export type OfflineRehearsalBlocker = SectionGenerationBlocker;

export interface OfflineRehearsalRequest {
  inputKey: string;
  expectedCandidateId: string | null;
}

export interface OfflineRehearsalState {
  input:
    { status: "ready"; inputKey: string } | { status: OfflineRehearsalBlocker };
  needsReview: boolean;
  candidate: {
    id: string;
    savedAt: string;
    origin: "offline_simulation";
    paragraphs: string[];
    sources: {
      id: string;
      kind: "technical_criterion" | "service_period" | "technical_requirement";
      source: ServicePeriodFact["source"];
    }[];
  } | null;
}

export type OfflineRehearsalResult =
  | { status: "saved"; candidateId: string }
  | { status: "blocked"; reason: OfflineRehearsalBlocker }
  | { status: "input_changed" | "candidate_changed" | "provider_failed" }
  | {
      status: "invalid_output";
      reason: "schema" | "size" | "citation" | "markup" | "block_scope";
      line?: number;
    };
