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
