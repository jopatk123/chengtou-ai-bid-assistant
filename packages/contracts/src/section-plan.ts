import type { SectionWritingContext } from "./section-context";

export interface SectionPlanInput {
  focus: string;
  targetWords: number;
  wantsTable: boolean;
  wantsImage: boolean;
}

export interface SavedSectionPlan {
  id: string;
  parentId: string | null;
  basisKey: string;
  savedAt: string;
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
