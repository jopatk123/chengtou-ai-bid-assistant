import type { SectionDraftCandidate } from "./section-draft";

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
      }
    | { status: "missing" | "stale" | "container" }
  );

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

export interface TechnicalDraftSnapshot {
  format: "technical-draft-v1";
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

/** 草稿导出的问题清单：只提示并保留占位，不阻止导出。 */
export type DraftExportWarning =
  FigurePlaceholderWarning | FigureUnavailableWarning | UnverifiedFactWarning;

export type DraftExportReview =
  | { status: "outline_required" | "fact_required" }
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

export interface DraftExportFileSummary {
  id: string;
  fileName: string;
  publishedAt: string;
  pendingCount: number;
  isCurrent: boolean;
  fileStatus: "verified" | "missing" | "changed";
}

export interface DraftExportPageState {
  review: DraftExportReview;
  latest: DraftExportFileSummary | null;
}
