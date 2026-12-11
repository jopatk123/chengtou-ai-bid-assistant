import type { ServicePeriodFact } from "./project-facts";
import type { SectionGenerationBlocker } from "./section-context";

/** 本节可引用的事实：已确认、有取值且不含敏感标注。 */
export type SectionFactEvidence = {
  id: string;
  groupTitle: string;
  label: string;
  value: string;
  version: number;
};

export interface SectionModelMaterialData {
  version: "section-model-material:v3";
  chapterTitle: string;
  plan: { focus: string; targetWords: number; wantsTable: boolean };
  servicePeriod: { value: string; sourceId: string };
  criteria: {
    name: string;
    points: number;
    criterion: string;
    sourceId: string;
  }[];
  /** 编号只是材料内的别名，事实条目 ID 与版本不发送给模型。 */
  facts: { id: string; groupTitle: string; label: string; value: string }[];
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
