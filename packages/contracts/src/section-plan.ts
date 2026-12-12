import type { SectionWritingContext } from "./section-context";
import type { FigureGeneration } from "./section-figure";

/** 模型可以产出的配图生成方式；原方案图片由用户导入，不由模型产出。 */
export const PLAN_FIGURE_METHODS = [
  "mermaid",
  "ai_image",
  "html_image",
] as const satisfies readonly FigureGeneration[];
export type PlanFigureMethod = (typeof PLAN_FIGURE_METHODS)[number];

export function isPlanFigureMethod(value: unknown): value is PlanFigureMethod {
  return (PLAN_FIGURE_METHODS as readonly unknown[]).includes(value);
}

/** 单节配图上限的最大值。 */
export const MAX_FIGURE_QUOTA = 4;

/** 旧计划没有配图方式时的默认方式：Mermaid 可本地渲染，不依赖外部图像模型。 */
export const DEFAULT_FIGURE_METHODS: readonly PlanFigureMethod[] = ["mermaid"];

/** 单节可以引用的知识文档数上限。 */
export const MAX_PLAN_KNOWLEDGE = 8;

/** 配图比例：每千字一张，至少一张，最多 `MAX_FIGURE_QUOTA` 张。 */
export function defaultFigureQuota(targetWords: number): number {
  return Math.min(
    MAX_FIGURE_QUOTA,
    Math.max(1, Math.round(targetWords / 1000)),
  );
}

export interface SectionPlanInput {
  focus: string;
  targetWords: number;
  /**
   * 本节要送进写作材料的知识文档 ID，顺序即材料顺序。
   * 只接受当前项目已引用且未失效的文档，项目库不复制文档正文。
   */
  knowledgeIds: string[];
  wantsTable: boolean;
  wantsImage: boolean;
  /** 允许模型使用的配图生成方式；`wantsImage` 为 true 时非空，否则为空。 */
  figureMethods: PlanFigureMethod[];
  /** 本节配图上限；`wantsImage` 为 true 时为 1 至 `MAX_FIGURE_QUOTA`，否则为 0。 */
  figureQuota: number;
}

export interface SavedSectionPlan {
  id: string;
  parentId: string | null;
  basisKey: string;
  savedAt: string;
  /** 由主进程保存，与 knowledgeIds 顺序一致。 */
  knowledgeVersions?: number[];
  plan: SectionPlanInput;
}

export interface SectionWritingPlanState {
  review:
    | { status: Exclude<SectionWritingContext["status"], "ready"> }
    | { status: "ready"; basisKey: string; suggestion: SectionPlanInput };
  saved: SavedSectionPlan | null;
  needsReview: boolean;
}

export interface SaveSectionPlanRequest {
  basisKey: string;
  expectedPlanId: string | null;
  plan: SectionPlanInput;
}
