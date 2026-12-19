import type { ServicePeriodFact } from "./project-facts";
import type { SectionGenerationBlocker } from "./section-context";
import type { PlanFigureMethod } from "./section-plan";

/** 本节可引用的事实：已确认、有取值且不含敏感标注。 */
export type SectionFactEvidence = {
  id: string;
  groupTitle: string;
  label: string;
  value: string;
  version: number;
};

/** 相邻章节提要：同一章内紧邻的前后两节，供衔接与避免重复。 */
export interface SectionNeighborMaterialEntry {
  position: "previous" | "next";
  number: string;
  title: string;
  /** 已采用正文的首段；未采用、待复核或含敏感标注时不出现。 */
  excerpt?: string;
  truncated?: boolean;
}

export interface SectionModelMaterialData {
  version: "section-model-material:v5";
  chapterTitle: string;
  plan: {
    focus: string;
    targetWords: number;
    wantsTable: boolean;
    wantsImage: boolean;
    /** 允许模型使用的配图生成方式；`wantsImage` 为 false 时为空。 */
    figureMethods: PlanFigureMethod[];
    /** 本节配图上限；`wantsImage` 为 false 时为 0。 */
    figureQuota: number;
  };
  servicePeriod: { value: string; sourceId: string };
  criteria: {
    name: string;
    points: number;
    criterion: string;
    sourceId: string;
  }[];
  /** 编号只是材料内的别名，事实条目 ID 与版本不发送给模型。 */
  facts: { id: string; groupTitle: string; label: string; value: string }[];
  /** 计划引用的知识分块；没有引用时不出现，旧材料结构保持不变。 */
  knowledge?: {
    id: string;
    documentTitle: string;
    heading?: string;
    text: string;
  }[];
  /** 相邻章节提要；本节没有同章邻居时不出现，旧材料结构保持不变。 */
  neighbors?: SectionNeighborMaterialEntry[];
  responseColumns?: string[];
  identifiers?: string[];
  excerpts: {
    id: string;
    kind: "technical_criterion" | "service_period" | "technical_requirement";
    text: string;
    truncated: boolean;
  }[];
}

export type KnowledgeSkipReason =
  "missing" | "not_ready" | "budget" | "removed" | "changed";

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
      knowledgeSources?: {
        id: string;
        documentId: string;
        location: string;
        version: number;
      }[];
      knowledgeSkipped?: { documentId: string; reason: KnowledgeSkipReason }[];
      sources: { id: string; source: ServicePeriodFact["source"] }[];
    };
