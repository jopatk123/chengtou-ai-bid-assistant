import type { TextModelFailure } from "./text-model-settings";

/**
 * 目录审核意见（FR-OUT-08）：意见不自动修改目录，逐条由用户处理。
 * 判定口径见 `docs/02-架构与技术路线.md` §7.3.4。
 */
export type OutlineReviewChecker = "program" | "ai";
export type OutlineReviewSeverity = "error" | "warning" | "suggestion";
export type OutlineReviewDisposition = "open" | "adopted" | "ignored";

export type OutlineReviewCode =
  | "score_uncovered"
  | "chapter_without_sections"
  | "duplicate_title"
  | "numbering_prefix"
  /** AI 检查项；模型任务接入前只出现在演示数据里。 */
  | "ai_near_duplicate"
  | "ai_structure";

export interface OutlineReviewIssue {
  /** 由检查项、节点和触发内容决定；目录改动后旧处理记录不再命中。 */
  id: string;
  checker: OutlineReviewChecker;
  severity: OutlineReviewSeverity;
  code: OutlineReviewCode;
  message: string;
  /** 建议的修改方向，仅供人工处理，不含可自动应用的改动。 */
  proposal?: string;
  nodeId?: string;
  number?: string;
  title?: string;
  disposition: OutlineReviewDisposition;
  ignoreReason?: string;
  handledAt?: string;
}

export interface OutlineReviewState {
  status: "outline_required" | "stale" | "ready";
  issues: OutlineReviewIssue[];
}

export interface SaveOutlineReviewDispositionRequest {
  issueId: string;
  disposition: OutlineReviewDisposition;
  /** 忽略时必填。 */
  reason?: string;
}

export type OutlineReviewAiRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "input_changed";

export type OutlineReviewAiRunFailure =
  | { phase: "transport"; reason: TextModelFailure; httpStatus?: number }
  | {
      phase: "output";
      reason: "schema" | "size" | "node" | "limit" | "credential_echo";
    };

export interface OutlineReviewAiRunSummary {
  id: string;
  status: OutlineReviewAiRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  failure?: OutlineReviewAiRunFailure;
}

export interface RunOutlineReviewAiRequest {
  runId: string;
  /** 读取时返回的目录依据指纹；目录变化后与请求不一致即拒绝发送。 */
  reviewKey: string;
  settingsRevision: string;
}

export type RunOutlineReviewAiResult =
  | { status: "stored"; run: OutlineReviewAiRunSummary }
  | {
      status:
        | "input_changed"
        | "settings_changed"
        | "model_unavailable"
        | "already_running"
        | "invalid_request"
        | "request_limit"
        | "sensitive_material"
        | "outline_required";
    };

/** AI 检查的运行与依据状态；意见本身随 `OutlineReviewState.issues` 返回。 */
export interface OutlineReviewAiState {
  /** 当前目录依据的指纹；未确认一级目录或依据待复核时为空。 */
  basisKey: string | null;
  /** 已保存的 AI 意见是否对应当前依据。 */
  findings: "none" | "current" | "stale";
  latest: OutlineReviewAiRunSummary | null;
  reviewedAt?: string;
  model?: string;
}

export interface OutlineReviewAiTask extends OutlineReviewAiRunSummary {
  projectId: string;
  projectName: string;
  /** 记录已从任务列表清理；原记录保留，供审核追溯。 */
  dismissedAt?: string;
}
