import type { SectionBodyBlock } from "./section-body-blocks";
import type { ServicePeriodFact } from "./project-facts";
import type { TextModelFailure } from "./text-model-settings";

export interface GenerateSectionModelRequest {
  runId: string;
  reviewKey: string;
  settingsRevision: string;
}

export type SectionModelRunFailure =
  | { phase: "transport"; reason: TextModelFailure; httpStatus?: number }
  | {
      phase: "output";
      reason:
        | "schema"
        | "size"
        | "citation"
        | "fact"
        | "missing_table"
        | "unexpected_table"
        | "credential_echo";
    }
  | { phase: "output"; reason: "markup"; line: number };

export type SectionModelRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "input_changed";

export interface SectionModelRunSummary {
  id: string;
  status: SectionModelRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  failure?: SectionModelRunFailure;
}

export interface SectionModelCandidate {
  id: string;
  markdown: string;
  blocks: SectionBodyBlock[];
  citations: { id: string; source: ServicePeriodFact["source"] }[];
  model: string;
  savedAt: string;
  needsReview: boolean;
}

export interface SectionModelRunState {
  latest: SectionModelRunSummary | null;
  candidate: SectionModelCandidate | null;
}

export type GenerateSectionModelResult =
  | { status: "stored"; run: SectionModelRunSummary }
  | {
      status:
        | "input_changed"
        | "settings_changed"
        | "model_unavailable"
        | "already_running"
        | "invalid_request"
        | "request_limit"
        | "sensitive_material";
    };

export interface SectionModelTask extends SectionModelRunSummary {
  chapterId: string;
  chapterTitle: string;
  projectId: string;
  projectName: string;
  /** 记录已从任务列表清理；原记录保留，供章节追溯。 */
  dismissedAt?: string;
}
