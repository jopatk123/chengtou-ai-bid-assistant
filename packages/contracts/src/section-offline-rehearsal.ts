import type { ServicePeriodFact } from "./project-facts";
import type { SectionWritingContext } from "./section-context";

export type OfflineRehearsalBlocker =
  | Exclude<SectionWritingContext["status"], "ready">
  | "plan_required"
  | "plan_stale"
  | "source_excerpt_unavailable"
  | "source_excerpt_limit";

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
      kind: "technical_criterion" | "service_period";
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
