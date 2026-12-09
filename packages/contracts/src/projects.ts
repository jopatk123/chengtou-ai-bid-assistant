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

export interface SourceBlock {
  ordinal: number;
  kind: "heading" | "paragraph" | "table";
  level?: number;
  text: string;
  rows?: string[][];
}

export interface ImportedDocx {
  generation: number;
  status: "pending" | "converted" | "failed";
  error?: string;
  blocks: SourceBlock[];
  id: string;
  name: string;
  sizeBytes: number;
  importedAt: string;
}

export type ImportResult = "imported" | "duplicate" | "cancelled";

export interface ScopeOptions {
  revision: string;
  ready: boolean;
  confirmedId: string | null;
  candidates: {
    id: string;
    name: string;
    source: {
      fileId: string;
      generation: number;
      ordinal: number;
      label: string;
    };
  }[];
}

export interface ProjectBridge {
  scopes(id: string): Promise<ScopeOptions>;
  confirmScope(id: string, revision: string, scopeId: string): Promise<void>;
  sources(id: string): Promise<ImportedDocx[]>;
  convertDocx(id: string, sourceId: string): Promise<void>;
  importDocx(id: string): Promise<ImportResult>;
  list(): Promise<ProjectSummary[]>;
  open(id: string): Promise<ProjectSummary | null>;
  create(name: string): Promise<ProjectSummary>;
}
