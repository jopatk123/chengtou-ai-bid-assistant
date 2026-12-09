import type { StepKey, StepStatus, WorkMode } from "./workflow";

export type StepStates = Partial<Record<StepKey, StepStatus>>;

export type ProjectSummary = {
  id: string;
  name: string;
  tenderNo: string;
  purchaser: string;
  mode: WorkMode;
  steps: StepStates;
  lastStep: StepKey;
  archived: boolean;
  updatedAt: string;
  bidDeadline?: string;
};

export interface ImportedDocx {
  id: string;
  name: string;
  sizeBytes: number;
  importedAt: string;
}

export type ImportResult = "imported" | "duplicate" | "cancelled";

export interface ProjectBridge {
  sources(id: string): Promise<ImportedDocx[]>;
  importDocx(id: string): Promise<ImportResult>;
  list(): Promise<ProjectSummary[]>;
  open(id: string): Promise<ProjectSummary | null>;
  create(name: string): Promise<ProjectSummary>;
}
