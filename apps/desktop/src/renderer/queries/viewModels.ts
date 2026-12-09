import type { StepKey, StepStatus, WorkMode } from "@chengtou/contracts";

/*
 * 渲染层视图模型。对应的 IPC 契约落地后，由 packages/contracts 的类型替换，
 * 字段命名尽量与功能需求 §3 的数据实体保持一致。
 */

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

export type SourceTarget = {
  fileId: string;
  ordinal: number;
  label: string;
};

export type Provenance = {
  taskName: string;
  model: string;
  createdAt: string;
  materials: string[];
};

export type ContentMode =
  "ai" | "template" | "rule" | "toc" | "manual" | "other";

export type OutlineNodeStatus =
  "not_started" | "draft" | "edited" | "stale" | "failed";

/** 一级章节属性，约束可用的内容模式（功能需求 FR-OUT-02）。 */
export type ChapterAttribute =
  | "general"
  | "business"
  | "technical"
  | "pricing"
  | "performance"
  | "toc"
  | "other";

export type OutlineNode = {
  id: string;
  title: string;
  mode: ContentMode;
  status: OutlineNodeStatus;
  words?: number;
  targetWords?: number;
  requirement?: string;
  scoreItemIds?: string[];
  /** 仅一级章节：属性与「本次投标是否包含」。 */
  attribute?: ChapterAttribute;
  included?: boolean;
  children?: OutlineNode[];
};

export type SourceBlock = {
  ordinal: number;
  kind: "heading" | "paragraph" | "table";
  level?: number;
  text: string;
};

export type SourceFile = {
  id: string;
  name: string;
  kind: "docx" | "pdf" | "xlsx";
  role: "tender" | "addendum" | "clarification";
  sizeBytes: number;
  blockCount: number;
  status: "converted" | "failed";
  error?: string;
  importedAt: string;
  blocks: SourceBlock[];
};

export type BidScope = {
  id: string;
  name: string;
  summary: string;
  budget?: string;
  selected: boolean;
  source: SourceTarget;
};

export type AddendumDecision = "adopt_revised" | "keep_original" | "pending";

export type AddendumItem = {
  id: string;
  clause: string;
  change: string;
  original: SourceTarget;
  revised: SourceTarget;
  decision: AddendumDecision;
};

export type AnalysisGroup =
  "project" | "time" | "qualification" | "scoring" | "delivery" | "contract";

export type AnalysisState =
  "found" | "not_mentioned" | "not_applicable" | "failed" | "not_run";

export type AnalysisBody =
  | {
      kind: "fields";
      fields: { label: string; value: string | null; source?: SourceTarget }[];
    }
  | { kind: "text"; paragraphs: string[]; sources: SourceTarget[] }
  | { kind: "scores"; scoreItemIds: string[] }
  | {
      kind: "risks";
      explicit: { text: string; source: SourceTarget }[];
      experience: { text: string; note: string }[];
    };

export type AnalysisItem = {
  key: string;
  title: string;
  group: AnalysisGroup;
  required: boolean;
  state: AnalysisState;
  userEdited?: boolean;
  reason?: string;
  error?: string;
  body?: AnalysisBody;
  provenance?: Provenance;
};

export type ScoreItem = {
  id: string;
  category: "technical" | "business";
  name: string;
  points: number;
  criterion: string;
  source: SourceTarget;
  mappedNodeId?: string;
};

export type TaskStatus =
  "running" | "queued" | "paused" | "failed" | "succeeded";

export type TaskItem = {
  id: string;
  name: string;
  status: TaskStatus;
  progress?: number;
  detail: string;
  startedAt: string;
};

export type TodoKind = "confirm" | "stale" | "missing" | "uncertain" | "failed";

export type TodoItem = {
  id: string;
  kind: TodoKind;
  title: string;
  origin: string;
  step: StepKey;
  nodeId?: string;
};

export type AiCallItem = {
  id: string;
  taskName: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  at: string;
  ok: boolean;
};

export type WorkbenchSnapshot = {
  project: ProjectSummary;
  savedAt: string;
  outline: OutlineNode[];
  sources: SourceFile[];
  bidScopes: BidScope[];
  bidScopeProvenance?: Provenance;
  addenda: AddendumItem[];
  analysis: AnalysisItem[];
  scoreItems: ScoreItem[];
  tasks: TaskItem[];
  todos: TodoItem[];
  aiCalls: AiCallItem[];
};
