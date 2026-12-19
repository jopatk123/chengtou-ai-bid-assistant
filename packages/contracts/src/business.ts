/**
 * 商务回填。
 * 取值优先级：user > credential > tender > fact > ai > rule。人工只做核对与兜底：
 * AI 给候选值，报价、身份信息、签署日期与签章位一律不替用户确认。
 */

import type { TemplateFieldStatus } from "./template";

export type BusinessValueSource =
  "user" | "credential" | "tender" | "fact" | "ai" | "rule";

export interface BusinessFieldValue {
  clauseText?: string;
  fieldId: string;
  sharedGroupKey?: string;
  name: string;
  chapterId: string;
  status: TemplateFieldStatus;
  fillBy: string;
  kind: string;
  /** 值的文本；附件字段为图片说明。 */
  value?: string;
  source?: BusinessValueSource;
  imageIds?: string[];
  /** 无法确定时的原因，不留空。 */
  unresolvedReason?: string;
  naReason?: string;
  signature: boolean;
  required: boolean;
  /** 上游（解析项、事实或模版版本）已变化，值仍在但需人工复核（M2-02-07）。 */
  needsReview?: boolean;
}

export interface BusinessManualItem {
  fieldId: string;
  name: string;
  chapterId: string;
  reason: string;
}

/** 审核界面左侧的按章统计：整本模版逐章分页，人工只看待处理数。 */
export interface BusinessChapterState {
  id: string;
  title: string;
  total: number;
  filled: number;
  /** 非已填、非不适用的字段数，含无法确定与签章等待人工事项。 */
  pending: number;
  na: number;
}

export interface BusinessFillState {
  /** 模版是否已确认；未确认不能回填。 */
  confirmed: boolean;
  /** 权威数据 + 规则能直接定的字段数。 */
  authorityResolved: number;
  /** 按底稿章节顺序，含没有字段的章节。 */
  chapters: BusinessChapterState[];
  values: BusinessFieldValue[];
  /** 签章、人工填写、无法确定与缺附件，集中给人工兜底。 */
  manual: BusinessManualItem[];
  /** 上游变化后只列出引用该上游的字段，不整体清空（FR-BIZ-10）。 */
  reviewFieldIds: string[];
  stats: { total: number; filled: number; unresolved: number; na: number };
  latest: BusinessFillRun | null;
  reviewKey: string | null;
  suggestions: "none" | "current" | "stale";
}

export type BusinessFillRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "input_changed";

export interface BusinessFillRun {
  id: string;
  status: BusinessFillRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  elapsedMs?: number;
  applied?: number;
  failure?: {
    phase: "transport" | "output" | "apply";
    reason: string;
    httpStatus?: number;
  };
}

/** 发给模型的材料：字段名、原句、章节标题与可用的权威条目，不含密钥和本机路径。 */
export interface BusinessFillMaterial {
  version: "business-fill-material:v1";
  chapters: { id: string; title: string }[];
  fields: { id: string; chapterId: string; name: string; context: string }[];
  authorities: { label: string; value: string; source: string }[];
}

export type BusinessFillMaterialReview =
  | {
      status: "blocked";
      reason:
        | "template_required"
        | "template_unconfirmed"
        | "field_required"
        | "material_limit";
    }
  | {
      status: "ready";
      data: BusinessFillMaterial;
      reviewKey: string;
      materialBytes: number;
    };

export interface RunBusinessFillRequest {
  runId: string;
  reviewKey: string;
  settingsRevision: string;
}

/** 以空白底稿幂等回填出的文件；没写进去的字段逐条给原因，不静默留白。 */
export interface BusinessFilledDraftSkip {
  fieldId: string;
  name: string;
  reason: string;
}

export interface BusinessFilledDraftResult {
  status: "written";
  /** 项目内相对路径，导出与快照按这个路径取文件。 */
  path: string;
  filled: number;
  na: number;
  skipped: BusinessFilledDraftSkip[];
}

export type RunBusinessFillResult =
  | { status: "stored"; run: BusinessFillRun }
  | {
      status:
        | "invalid_request"
        | "template_required"
        | "template_unconfirmed"
        | "field_required"
        | "input_changed"
        | "already_running"
        | "request_limit"
        | "model_unavailable"
        | "settings_changed";
    };
