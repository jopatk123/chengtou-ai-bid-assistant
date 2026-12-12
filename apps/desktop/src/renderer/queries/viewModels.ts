import type {
  AddendumConflict,
  ProjectSummary,
  SourceBlock,
  SourceKind,
  StepKey,
} from "@chengtou/contracts";
export type {
  AddendumChangeKind,
  AddendumConflict,
  AddendumDecisionKind,
  ProjectSummary,
  SourceBlock,
  StepStates,
} from "@chengtou/contracts";

export type SourceTarget = {
  row?: number;
  generation?: number;
  block?: SourceBlock;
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

export type SourceFile = {
  generation?: number;
  id: string;
  name: string;
  kind: SourceKind;
  role: "tender" | "addendum" | "clarification";
  sizeBytes: number;
  blockCount: number;
  status: "pending" | "converted" | "failed";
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

export type AddendumItem = AddendumConflict;
export type AddendumDecision = AddendumItem["decision"];

export type AnalysisGroup =
  "project" | "time" | "qualification" | "scoring" | "delivery" | "contract";

export type AnalysisState =
  "found" | "not_mentioned" | "not_applicable" | "failed" | "not_run";

export type AnalysisBody =
  | {
      kind: "fields";
      fields: { label: string; value: string | null; source?: SourceTarget }[];
    }
  | {
      kind: "clauses";
      label: string;
      clauses: import("@chengtou/contracts").SourcedPassage[];
    }
  | { kind: "text"; paragraphs: string[]; sources: SourceTarget[] }
  | {
      kind: "scores";
      scoreItemIds: string[];
      items?: ScoreItem[];
      rules?: { text: string; source: SourceTarget }[];
    }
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
  "running" | "queued" | "paused" | "failed" | "succeeded" | "cancelled";

export type TaskItem = {
  id: string;
  name: string;
  status: TaskStatus;
  progress?: number;
  detail: string;
  startedAt: string;
  /** 任务归属的步骤；待办按它决定跳转目标。 */
  step?: StepKey;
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
  inputTokens?: number;
  outputTokens?: number;
  durationMs: number;
  at: string;
  ok: boolean;
  label?: string;
};

export type WorkbenchSnapshot = {
  project: ProjectSummary;
  savedAt: string;
  outline: OutlineNode[];
  sources: SourceFile[];
  scopeOptions?: import("@chengtou/contracts").ScopeOptions;
  bidScopes: BidScope[];
  bidScopeProvenance?: Provenance;
  addenda: AddendumItem[];
  projectInfo?: import("@chengtou/contracts").ProjectInfoState;
  projectOverview?: import("@chengtou/contracts").SourcedTextState;
  responseRequirements?: import("@chengtou/contracts").ResponseRequirementsState;
  purchaser?: import("@chengtou/contracts").PurchaserState;
  delivery?: import("@chengtou/contracts").DeliveryState;
  technicalScores?: import("@chengtou/contracts").TechnicalScoreState;
  analysis: AnalysisItem[];
  scoreItems: ScoreItem[];
  tasks: TaskItem[];
  todos: TodoItem[];
  aiCalls: AiCallItem[];
};
