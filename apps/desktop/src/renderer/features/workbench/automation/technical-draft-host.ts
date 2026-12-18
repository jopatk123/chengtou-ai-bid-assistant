import type { ProjectBridge, SettingsBridge } from "@chengtou/contracts";

export type TechnicalDraftProjects = Pick<
  ProjectBridge,
  | "open"
  | "projectInfo"
  | "technicalScores"
  | "projectOverview"
  | "responseRequirements"
  | "purchaser"
  | "delivery"
  | "tenderState"
  | "confirmAnalysis"
  | "readOutlineSelection"
  | "readOutlineDraft"
  | "suggestInitialOutline"
  | "saveOutlineDraft"
  | "confirmOutlineSelection"
  | "readServicePeriod"
  | "confirmServicePeriod"
  | "readSectionBatchPreview"
  | "readSectionPlan"
  | "saveSectionPlan"
  | "readSectionBatch"
  | "startSectionBatch"
  | "cancelSectionBatch"
  | "adoptSectionModel"
>;

export type TechnicalDraftHost = {
  authorizedRevision?: string;
  projects: TechnicalDraftProjects;
  settings: Pick<SettingsBridge, "readTextModel">;
  delay?: (ms: number, signal: AbortSignal) => Promise<void>;
  createBatchId?: () => string;
};

export type DraftProgress = (message: string) => void;
