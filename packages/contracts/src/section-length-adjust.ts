import type { ServicePeriodFact } from "./project-facts";
import type { SectionBodyBlock } from "./section-body-blocks";
import type { SectionGenerationBlocker } from "./section-context";
import type { SectionModelMaterialData } from "./section-model-material";
import type { SectionModelRunStatus } from "./section-model-run";
import type { TextModelFailure } from "./text-model-settings";

/** 字数调整（FR-WRT-06）：在已采用正文的基础上扩写或压缩。 */
export type SectionLengthDirection = "expand" | "compress";

export interface AdjustSectionLengthRequest {
  runId: string;
  reviewKey: string;
  settingsRevision: string;
  direction: SectionLengthDirection;
}

export type SectionLengthRunFailure =
  | { phase: "transport"; reason: TextModelFailure; httpStatus?: number }
  | {
      phase: "output";
      reason:
        | "schema"
        | "size"
        | "citation"
        | "fact"
        | "table_changed"
        | "figure_changed"
        | "length_direction"
        | "credential_echo";
    }
  | { phase: "output"; reason: "markup"; line: number };

/** 一次模型调用的运行状态与单节写作相同。 */
export type SectionLengthRunStatus = SectionModelRunStatus;

export interface SectionLengthRunSummary {
  id: string;
  status: SectionLengthRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  direction: SectionLengthDirection;
  targetWords: number;
  currentWords: number;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  failure?: SectionLengthRunFailure;
}

export interface SectionLengthCandidate {
  id: string;
  direction: SectionLengthDirection;
  targetWords: number;
  /** 调整前已采用正文的字数，按 `countSectionText` 口径。 */
  currentWords: number;
  /** 调整后候选正文的字数，口径同上。 */
  words: number;
  markdown: string;
  blocks: SectionBodyBlock[];
  citations: { id: string; source: ServicePeriodFact["source"] }[];
  model: string;
  savedAt: string;
  needsReview: boolean;
}

/** 不能调整的原因：写作依据不齐，或当前正文缺失、待复核、已无可压缩的余量。 */
export type SectionLengthBlocker =
  | SectionGenerationBlocker
  | "body_required"
  | "body_stale"
  | "response_table"
  | "length_unavailable"
  | "material_limit"
  | "sensitive_material";

export interface SectionLengthAdjustState {
  basis: "ready" | SectionLengthBlocker;
  latest: SectionLengthRunSummary | null;
  candidate: SectionLengthCandidate | null;
}

export interface SectionLengthMaterialData {
  version: "section-length-material:v1";
  chapterTitle: string;
  plan: { focus: string; targetWords: number };
  direction: SectionLengthDirection;
  targetWords: number;
  currentWords: number;
  /** 当前已采用正文：有 Markdown 时按原样发送，否则按段落空行拼接。 */
  currentBody: string;
  servicePeriod: SectionModelMaterialData["servicePeriod"];
  criteria: SectionModelMaterialData["criteria"];
  facts: SectionModelMaterialData["facts"];
  excerpts: SectionModelMaterialData["excerpts"];
}

/** 本机材料核对；出处只留在本机，发送给模型的只有别名。 */
export type SectionLengthMaterialReview =
  | { status: "blocked"; reason: SectionLengthBlocker }
  | {
      status: "ready";
      data: SectionLengthMaterialData;
      reviewKey: string;
      materialBytes: number;
      sources: { id: string; source: ServicePeriodFact["source"] }[];
    };

export type AdjustSectionLengthResult =
  | { status: "stored"; run: SectionLengthRunSummary }
  | { status: "blocked"; reason: SectionLengthBlocker }
  | {
      status:
        | "input_changed"
        | "settings_changed"
        | "model_unavailable"
        | "already_running"
        | "invalid_request"
        | "request_limit";
    };

export interface SectionLengthTask extends SectionLengthRunSummary {
  chapterId: string;
  chapterTitle: string;
  projectId: string;
  projectName: string;
  /** 记录已从任务列表清理；原记录保留，供章节追溯。 */
  dismissedAt?: string;
}
