/**
 * 投标模板。
 * 已落地「导入 DOCX 底稿 → 定章节块范围 → 边车文件 → 扫字段候选 → AI 判定填法
 * → 人工核对字段清单并确认」；字段值由 `business.ts` 的回填链路读写，
 * 审核界面、规则表与整本导出随后续能力补齐。
 */

export type TemplateSourceKind = "tender" | "imported";
export type TemplateStatus =
  "extracting" | "review" | "confirmed" | "stale" | "failed";

export type TemplateFieldKind =
  "text" | "checkbox" | "select" | "attachment" | "table";

/** 谁负责给字段取值：AI 候选、人工补录、规则计算。 */
export type TemplateFillBy = "ai" | "manual" | "rule";

export type TemplateFieldStatus =
  "pending" | "filled" | "unresolved" | "na" | "stale";

export interface TemplateChapter {
  /**
   * 章节编号：与写作目录同名的节点直接用目录节点 ID；
   * 底稿里存在但目录里没有的章节用 `draft:<序号>`，确认字段时由用户处理归属。
   */
  id: string;
  title: string;
  /** 是否在已确认的写作目录里找到同名节点。 */
  inOutline: boolean;
  /** 模版正文块范围，0 基半开区间。 */
  startBlock: number;
  endBlock: number;
  /** 本章已识别的字段数；字段扫描未接入时为 0。 */
  fieldCount: number;
}

export interface TemplateField {
  id: string;
  chapterId: string;
  name: string;
  subject: string;
  fillBy: TemplateFillBy;
  kind: TemplateFieldKind;
  signature: boolean;
  required: boolean;
  instruction?: string;
  context?: string;
  /** 同名同义字段共用一个值；各位置保留独立编号和原句。 */
  sharedGroupKey?: string;
  /** 标记不适用的理由。 */
  naReason?: string;
  /** 无法确定的原因。 */
  unresolvedReason?: string;
  status: TemplateFieldStatus;
  version: number;
}

export interface TemplateSummary {
  id: string;
  version: number;
  sourceKind: TemplateSourceKind;
  status: TemplateStatus;
  createdAt: string;
  /** 底稿按标题/段落/表格切出的块数。 */
  blockCount: number;
  chapters: TemplateChapter[];
  fields: TemplateField[];
}

export type TemplateExtractOptions = {
  automatic?: boolean;
  sourceId?: string;
  startBlock?: number;
  locateRevision?: string;
};
export type TemplateSourceChoice = {
  startBlock: number;
  lastLine: string;
  id: string;
  name: string;
  title: string;
  preview: string;
};
export type ImportTemplateResult =
  | { status: "choose"; choices: TemplateSourceChoice[] }
  | {
      status: "imported";
      template: TemplateSummary;
      /** 无 Word 格式章时按施工招标第八章重建的底稿。 */
      reconstructed?: boolean;
      notice?: string;
    }
  /** 用户在文件选择框里取消。 */
  | { status: "cancelled" }
  /** 文件不是可读的 DOCX，或复制失败；原因原样展示。 */
  | { status: "invalid"; message: string; canLocate?: boolean };

/** 字段分类（M2-01-03）：让模型判断每个候选字段怎么填、是否必填、要不要签章。 */
export type TemplateClassifyRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "input_changed";

export interface TemplateClassifyRun {
  id: string;
  status: TemplateClassifyRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  elapsedMs?: number;
  /** 本次实际写回的字段数。 */
  applied?: number;
  failure?: {
    phase: "transport" | "output" | "apply";
    reason: string;
    httpStatus?: number;
  };
}

/** 发送给模型的材料：包含字段名、原句、待判断段落和章节标题，不附加回填值。 */
export interface TemplateClassifyMaterial {
  version: "template-classify-material:v1";
  chapters: { id: string; title: string }[];
  fields: { id: string; chapterId: string; name: string; context: string }[];
}

export type TemplateClassifyMaterialReview =
  | {
      status: "blocked";
      reason: "template_required" | "field_required" | "material_limit";
    }
  | {
      status: "ready";
      data: TemplateClassifyMaterial;
      reviewKey: string;
      materialBytes: number;
    };

export interface TemplateClassifyState {
  /** 材料指纹；没有可分类的字段时为空。 */
  reviewKey: string | null;
  /** 建议与当前依据的关系：从未生成、仍然适用、依据已变。 */
  suggestions: "none" | "current" | "stale";
  latest: TemplateClassifyRun | null;
  reviewedAt?: string;
  model?: string;
}

export interface RunTemplateClassifyRequest {
  runId: string;
  reviewKey: string;
  settingsRevision: string;
}

export type RunTemplateClassifyResult =
  | { status: "stored"; run: TemplateClassifyRun }
  | {
      status:
        | "invalid_request"
        | "template_required"
        | "field_required"
        | "input_changed"
        | "already_running"
        | "request_limit"
        | "model_unavailable"
        | "settings_changed";
    };

/** 字段清单编辑（M2-01-05）：人只做判断题，AI 给候选，改完即可确认。 */
export type TemplateFieldPatch = {
  name?: string;
  chapterId?: string;
  fillBy?: TemplateFillBy;
  kind?: TemplateFieldKind;
  required?: boolean;
  signature?: boolean;
  instruction?: string | null;
};

export interface TemplateChapterPreviewLine {
  fieldId: string;
  name: string;
  fillBy: TemplateFillBy;
  kind: TemplateFieldKind;
  status: TemplateFieldStatus;
  /** 该字段导出后的样子：占位、签章留白或不适用说明，不伪造值。 */
  text: string;
}

export type TemplateChapterPreview =
  | { status: "template_required" | "chapter_required" }
  | {
      status: "ready";
      chapterId: string;
      title: string;
      lines: TemplateChapterPreviewLine[];
    };
