import type { SectionGenerationBlocker } from "./section-context";
import type { SectionModelRunFailure } from "./section-model-run";

/** Why a section cannot enter a batch, or why a queued item never reached the model. */
export type SectionBatchBlocker =
  | SectionGenerationBlocker
  | "material_limit"
  | "sensitive_material"
  | "request_limit"
  | "already_running"
  | "settings_changed"
  | "model_unavailable"
  | "invalid_request"
  | "input_changed";

export type SectionBatchItemStatus =
  | "queued"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "blocked"
  | "interrupted";

export type SectionBatchStatus =
  "running" | "paused" | "completed" | "cancelled" | "interrupted";

/** One writing leaf as it stands before any batch is approved. */
export interface SectionBatchCandidate {
  chapterId: string;
  number: string;
  title: string;
  status: "ready" | "blocked";
  reason?: SectionBatchBlocker;
  /** Present only when the section can be sent; binds the approved material. */
  reviewKey?: string;
  materialBytes?: number;
  /** A completed candidate already matches the current input. */
  hasCandidate: boolean;
  hasBody: boolean;
  currentCandidateId?: string;
  reviewReasons: string[];
  targetWords?: number;
  knowledgeTitles?: string[];
  figureQuota?: number;
  running: boolean;
}

export interface StartSectionBatchRequest {
  batchId: string;
  settingsRevision: string;
  concurrency: number;
  items: { chapterId: string; reviewKey: string }[];
}

export type StartSectionBatchResult =
  | { status: "started" }
  | {
      status:
        | "invalid_request"
        | "settings_changed"
        | "model_unavailable"
        | "input_changed"
        | "already_running"
        | "empty";
    };

export interface SectionBatchItem {
  chapterId: string;
  number: string;
  title: string;
  status: SectionBatchItemStatus;
  attempts: number;
  runId?: string;
  reason?: SectionBatchBlocker;
  failure?: SectionModelRunFailure;
  startedAt?: string;
  finishedAt?: string;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  model?: string;
}

export interface SectionBatchState {
  id: string;
  status: SectionBatchStatus;
  concurrency: number;
  settingsRevision: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  items: SectionBatchItem[];
}

/** A batch as the task center lists it; the items stay out of the list payload. */
export interface SectionBatchTask {
  id: string;
  projectId: string;
  projectName: string;
  status: SectionBatchStatus;
  concurrency: number;
  model: string;
  createdAt: string;
  updatedAt: string;
  total: number;
  finished: number;
  /** Model requests sent by this batch, counting retries. */
  attempts: number;
  /** 记录已从任务列表清理；原记录保留，供章节追溯。 */
  dismissedAt?: string;
}

export type SectionBatchActionResult =
  | { status: "ok" }
  | {
      status:
        | "invalid_request"
        | "not_found"
        | "not_running"
        | "not_retryable"
        | "already_running"
        | "input_changed"
        | "settings_changed"
        | "model_unavailable";
    };
