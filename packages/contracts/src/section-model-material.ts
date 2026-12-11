import type { ServicePeriodFact } from "./project-facts";
import type { SectionGenerationBlocker } from "./section-context";

export interface SectionModelMaterialData {
  version: "section-model-material:v2";
  chapterTitle: string;
  plan: { focus: string; targetWords: number; wantsTable: boolean };
  servicePeriod: { value: string; sourceId: string };
  criteria: {
    name: string;
    points: number;
    criterion: string;
    sourceId: string;
  }[];
  excerpts: {
    id: string;
    kind: "technical_criterion" | "service_period";
    text: string;
    truncated: boolean;
  }[];
}

/** Local data review; sources are locators, not part of the material payload. */
export type SectionModelMaterialReview =
  | {
      status: "blocked";
      reason:
        SectionGenerationBlocker | "material_limit" | "sensitive_material";
    }
  | {
      status: "ready";
      data: SectionModelMaterialData;
      reviewKey: string;
      materialBytes: number;
      sources: { id: string; source: ServicePeriodFact["source"] }[];
    };
