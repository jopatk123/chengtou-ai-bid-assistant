import type { ContentMode } from "./outline";
import type { ServicePeriodFact } from "./project-facts";

export type SectionScoreEvidence = {
  id: string;
  name: string;
  points: number;
  criterion: string;
  source: ServicePeriodFact["source"];
};

export type SectionWritingContext =
  | {
      status:
        | "outline_required"
        | "outline_stale"
        | "chapter_excluded"
        | "fact_required"
        | "fact_stale"
        | "evidence_unavailable";
    }
  | {
      status: "ready";
      basisKey: string;
      chapter: {
        id: string;
        title: string;
        note?: string;
        targetWords?: number;
        contentMode?: ContentMode;
      };
      versions: {
        scope: number;
        analysis: string;
        outlineConfirmation: string;
        servicePeriodConfirmation: string;
        technicalScores: number;
        servicePeriodAnalysis: number;
      };
      servicePeriod: { value: string; source: ServicePeriodFact["source"] };
      scores: SectionScoreEvidence[];
    };

/** Shared prerequisites for preparing any model or simulated chapter input. */
export type SectionGenerationBlocker =
  | Exclude<SectionWritingContext["status"], "ready">
  | "non_ai_chapter"
  | "plan_required"
  | "plan_stale"
  | "source_excerpt_unavailable"
  | "requirements_incomplete"
  | "source_excerpt_limit";
