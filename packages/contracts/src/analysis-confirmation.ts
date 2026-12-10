export const technicalAnalysisKeys = [
  "projectInfo",
  "projectOverview",
  "partAInfo",
  "techRequirements",
  "deliveryAndServiceRequirements",
  "responseFileRequirements",
] as const;
export type TechnicalAnalysisKey = (typeof technicalAnalysisKeys)[number];

export interface AnalysisConfirmation {
  scopeVersion: number;
  versions: Record<TechnicalAnalysisKey, number>;
}

export interface ManualConclusion {
  state: "not_mentioned" | "not_applicable";
  reason: string;
}

export interface ManualConclusionRequest extends ManualConclusion {
  key: TechnicalAnalysisKey;
  scopeVersion: number;
  resultVersion: number;
}

export type AnalysisRunVersion =
  | number
  | { scopeVersion: number; replaceVersion: number }
  | { scopeVersion: number; pendingOnly: true };
