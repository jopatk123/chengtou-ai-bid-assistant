import type { SourceBlock } from "./projects";

export const projectInfoLabels = [
  "项目名称",
  "项目编号",
  "采购方式",
  "预算金额",
] as const;
export type InfoLabel = (typeof projectInfoLabels)[number];
export interface InfoField {
  label: InfoLabel;
  value: string;
  source: {
    fileId: string;
    generation: number;
    ordinal: number;
    label: string;
    block: SourceBlock;
  };
}
export interface ProjectInfoEdit {
  scopeVersion: number;
  resultVersion: number;
  values: string[];
}
export interface ProjectInfoResult {
  userEdited?: boolean;
  version: number;
  scopeVersion: number;
  fields: InfoField[];
  manual?: import("./analysis-confirmation").ManualConclusion;
  error?: string;
}
export interface ProjectInfoState {
  lockedVersion: number | null;
  result: ProjectInfoResult | null;
}
