import type { RuleTable } from "./rule-table";
import type { SectionDraftCandidate } from "./section-draft";
import type { StyleTemplateConfig } from "./style-template";
import {
  constructionCredentialChapter,
  periodGateMessage,
  type TenderKind,
} from "./tender-kind";

type DraftChapterHeading = {
  id: string;
  title: string;
  number?: string;
  depth?: 1 | 2 | 3;
};

export type DraftExportChapter = DraftChapterHeading &
  (
    | {
        status: "ready";
        adoptedId: string;
        bodyVersionId?: string;
        paragraphs: string[];
        contentHtml?: string;
        source: SectionDraftCandidate["source"];
        sourceLabels?: string[];
        responseProblem?: string;
      }
    | { status: "missing" | "stale" | "container" }
  );

export const pendingMarker = /【(待填写|待复核|待核实)[^【】\r\n]*】/u;

export function colonMarkerNeedsAttention(chapter: DraftExportChapter) {
  return chapterNeedsAttention(
    chapter,
    /【(待填写|待复核|待核实)(?:：[^【】]*)?】/u,
  );
}

export function draftChapterNeedsAttention(chapter: DraftExportChapter) {
  return chapterNeedsAttention(chapter, pendingMarker);
}

/** 历史草稿封面只识别前两类标记。 */
export function legacyChapterNeedsAttention(chapter: DraftExportChapter) {
  return chapterNeedsAttention(chapter, /【(待填写|待复核)(?:：[^【】]*)?】/u);
}
function chapterNeedsAttention(chapter: DraftExportChapter, marker: RegExp) {
  return (
    draftChapterPending(chapter) ||
    marker.test(chapter.title) ||
    (chapter.status === "ready" &&
      (!!chapter.responseProblem ||
        chapter.paragraphs.some((text) => marker.test(text))))
  );
}

export function draftChapterPending(chapter: DraftExportChapter) {
  return chapter.status === "missing" || chapter.status === "stale";
}

/** 快照锁定的图片资源：重导时按当时的文件和内容指纹取图，不随之后的替换或删除变化。 */
export interface DraftExportAsset {
  id: string;
  /** 相对项目文件夹的路径。 */
  filePath: string;
  sha256: string;
}

/**
 * 本次导出套用的样式模板：连同配置一起锁定，模板之后被修改或删除都不影响快照重导。
 */
export interface DraftExportStyle {
  templateId: string;
  name: string;
  version: number;
  config: StyleTemplateConfig;
}

export type BoqItem = {
  name: string;
  spec?: string | null;
  unit?: string | null;
  quantity?: string | null;
  unitPrice?: string | null;
  amountFen: number | null;
};

export interface BusinessDraftSnapshot {
  layout?: "merged-styles-v2";
  version: number;
  blankSha256: string;
  /** 合册重导沿用当时已确认的施工清单。 */
  boqItems?: BoqItem[];
  /** 按内容摘要归档的商务附件，旧快照无此项。 */
  images?: { id: string; sha256: string }[];
  conflicts?: string[];
  requiresPricedXml?: true;
  chapters: {
    id: string;
    title?: string;
    startBlock: number;
    endBlock: number;
  }[];
  fields: Record<string, string | number | null>[];
  staleIds: string[];
}

export interface TechnicalDraftSnapshot {
  /** 未设置时沿用旧版技术标快照。 */
  workMode?: "full";
  ruleTables?: RuleTable[];
  business?: BusinessDraftSnapshot;
  format: "technical-draft-v1";
  /** 仅在待核实标记影响封面计数时升级指纹。 */
  countUnverified?: true;
  countFreeformMarkers?: true;
  headingLayout?: "single-number-v1" | "single-number-v2";
  /**
   * 套用的样式模板；样式加入快照之前的快照没有该字段，
   * 重导时沿用当时的内置版式，保证与历史导出件逐字节一致。
   */
  style?: DraftExportStyle;
  /** 旧模板快照沿用原渲染方式，避免重导时改变文件。 */
  styleLayout?: "template-v2" | "template-v3" | "template-v4";
  projectName: string;
  scopeVersion: number;
  outlineConfirmationId: string;
  factConfirmationId: string;
  chapters: DraftExportChapter[];
  /**
   * 本次导出的正文引用的可嵌入图片资源，按编号排序。
   * 该字段加入前的快照没有这份清单，重导时其中的配图按占位处理。
   */
  assets?: DraftExportAsset[];
  /** 带图草稿的 Word 版式版本，进入预检指纹。 */
  imageLayout?: "inline-v1";
  /**
   * 本次导出写入目录页、章节书签和页码引用域，页码由目标办公软件更新域得到。
   * 该字段加入前的快照没有目录页，重导时保持当时的渲染结果。
   */
  toc?: "front-matter-v1";
  /** 区分早期误用草稿说明的定稿，旧快照仍可原样重导。 */
  finalLayout?: "technical-v1";
  /** 按标种切换预检口径；加入前的快照按服务标处理。 */
  tenderKind?: TenderKind;
}

export interface FigurePlaceholderWarning {
  kind: "figure_placeholder";
  chapterId: string;
  title: string;
  /** 正文中的配图占位段落数；导出按占位保留，不阻止导出。 */
  figurePlaceholders: number;
}

export interface FigureUnavailableWarning {
  kind: "figure_unavailable";
  chapterId: string;
  title: string;
  /** 本节按占位导出的配图数：待生成、生成失败、文件缺失或格式不能嵌入。 */
  figures: number;
}

export interface UnverifiedFactWarning {
  kind: "unverified_fact";
  factId: string;
  /** 事实名，用于定位到事实表条目。 */
  label: string;
  /** 引用该补全值且会进入本次导出的章节标题。 */
  chapters: string[];
}

export interface RuleTableWarning {
  kind: "rule_table";
  /** 未确认、待复核或页码目标缺失等说明。 */
  message: string;
}

/** 草稿导出的问题清单：只提示并保留占位，不阻止导出；定稿遇到任一项即阻止。 */
export type DraftExportWarning =
  | FigurePlaceholderWarning
  | FigureUnavailableWarning
  | UnverifiedFactWarning
  | RuleTableWarning
  | { kind: "business"; message: string; target?: "facts" };

export type DraftExportReview =
  | { status: "outline_required" | "fact_required" }
  /** 导出请求指定的样式模板已不存在，需要重新选择。 */
  | { status: "style_required" }
  | { status: "no_current_body"; chapters: DraftExportChapter[] }
  | {
      status: "ready";
      reviewKey: string;
      snapshot: TechnicalDraftSnapshot;
      warnings: DraftExportWarning[];
    };

export interface FrozenDraftExport {
  id: string;
  frozenAt: string;
  snapshot: TechnicalDraftSnapshot;
}

/**
 * 导出件类型：草稿保留占位、允许带着问题导出；定稿要求预检无问题且导出件没有待填写。
 */
export type DraftExportMode = "draft" | "final";

export interface DraftExportFileSummary {
  id: string;
  mode: DraftExportMode;
  fileName: string;
  deliveryName: string;
  publishedAt: string;
  /** 导出时的模板名称和版号；没有套用模板的历史记录为 null。 */
  style: Pick<DraftExportStyle, "name" | "version"> | null;
  /** 取自导出件正文的字数，口径同 `countSectionText`；统计加入前的记录为 `null`。 */
  words: number | null;
  /** 导出件里的待填写标记数，含无法导出的图片；统计加入前的记录为 `null`。 */
  placeholders: number | null;
  /**
   * 页码状态：`pending_update` 表示导出件写入了目录与页码域，须在目标办公软件更新域后核对；
   * `not_generated` 表示导出件没有页码（目录页加入之前的快照）。
   */
  pageStatus: "pending_update" | "not_generated";
  isCurrent: boolean;
  fileStatus: "verified" | "missing" | "changed" | "unreadable";
}

/** 导出件交给系统默认程序打开的结果。 */
export type OpenDraftExportResult =
  { status: "opened" } | { status: "open_failed" };

export const MAX_DRAFT_EXPORT_HISTORY = 20;

export type DraftChecklistGroup = {
  title: string;
  tasks: string[];
} & (
  | { step: "facts" | "template" | "business" | "settings" }
  | { step: "writing" | "outline"; chapterId: string; editable?: boolean }
);

export interface DraftExportPageState {
  checklist: DraftChecklistGroup[];
  review: DraftExportReview;
  latest: DraftExportFileSummary | null;
  /** 最近的导出记录，按保存顺序倒序；文件状态逐条校验。 */
  history: DraftExportFileSummary[];
}

/**
 * 定稿的阻止项：任一存在就不出定稿件。草稿遇到同样的项只提示并保留占位，
 * 因此这份清单只用于定稿，界面用它禁用按钮并说明原因。
 */
export function finalExportBlockers(
  review: DraftExportReview,
  kind: TenderKind = "service",
): string[] {
  if (review.status !== "ready") {
    if (review.status === "style_required")
      return ["所选样式模板已不存在，请重新选择。"];
    if (review.status === "no_current_body")
      return ["至少一节须采用基于当前版本的正文。"];
    return [
      review.status === "outline_required"
        ? "请先确认当前一级目录。"
        : periodGateMessage(
            review.status === "fact_required" ? kind : "service",
          ),
    ];
  }
  const blockers: string[] = [];
  const { projectName, style, chapters } = review.snapshot;
  const checkText = (location: string, text: string | null | undefined) => {
    const marker = text?.match(pendingMarker);
    if (marker) blockers.push(`${location}仍含「${marker[1]}」标记`);
  };
  checkText("项目名称", projectName);
  checkText("模板页眉", style?.config.header.text);
  checkText("模板页脚", style?.config.footer.text);
  for (const chapter of chapters) {
    if (kind === "construction" && constructionCredentialChapter(chapter.title))
      continue;
    checkText(`「${chapter.title}」标题`, chapter.title);
    if (draftChapterPending(chapter))
      blockers.push(
        `「${chapter.title}」${chapter.status === "stale" ? "待复核" : "待填写"}`,
      );
    if (chapter.status === "ready" && chapter.responseProblem)
      blockers.push(`「${chapter.title}」${chapter.responseProblem}`);
    if (chapter.status === "ready")
      checkText(`「${chapter.title}」正文`, chapter.paragraphs.join("\n"));
  }
  for (const warning of review.warnings) {
    if (warning.kind === "figure_placeholder")
      blockers.push(
        `「${warning.title}」${warning.figurePlaceholders} 处配图占位`,
      );
    else if (warning.kind === "figure_unavailable")
      blockers.push(`「${warning.title}」${warning.figures} 张配图无法导出`);
    else if (warning.kind === "rule_table" || warning.kind === "business")
      blockers.push(warning.message);
    else blockers.push(`事实「${warning.label}」未核实`);
  }
  return blockers;
}
