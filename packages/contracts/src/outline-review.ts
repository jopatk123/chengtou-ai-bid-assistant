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
