/**
 * 样式模板只描述 Word 版式，不含项目正文，也不是投标模板（FR-LIB-08、FR-EXP-05）。
 * 导出快照会连同配置一起锁定，模板之后被修改或删除都不影响历史快照重导。
 */

export const STYLE_PAGE_SIZES = ["A4", "A3", "B5", "Letter"] as const;

export type StylePageSize = (typeof STYLE_PAGE_SIZES)[number];

/** 纸张短边与长边，单位毫米；横向时宽高互换。 */
export const STYLE_PAGE_DIMENSIONS_MM = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  B5: { width: 176, height: 250 },
  Letter: { width: 215.9, height: 279.4 },
} as const satisfies Record<StylePageSize, { width: number; height: number }>;

export const STYLE_ORIENTATIONS = ["portrait", "landscape"] as const;

export type StyleOrientation = (typeof STYLE_ORIENTATIONS)[number];

export const STYLE_ALIGNMENTS = ["left", "center", "right", "justify"] as const;

export type StyleAlignment = (typeof STYLE_ALIGNMENTS)[number];

export const STYLE_LINE_SPACING_MODES = ["multiple", "exact"] as const;

export type StyleLineSpacingMode = (typeof STYLE_LINE_SPACING_MODES)[number];

export const STYLE_PAGE_NUMBER_FORMATS = [
  "arabic",
  "romanLower",
  "romanUpper",
] as const;

export type StylePageNumberFormat = (typeof STYLE_PAGE_NUMBER_FORMATS)[number];

/** 标题层级数：一级、二级、三级。 */
export const STYLE_HEADING_LEVELS = 3;

/** 配置取值范围；主进程校验与界面表单共用同一份。 */
export const STYLE_LIMITS = {
  sizePt: { min: 6, max: 72 },
  spacingPt: { min: 0, max: 72 },
  lineSpacingMultiple: { min: 0.5, max: 10 },
  lineSpacingExactPt: { min: 6, max: 72 },
  firstLineIndentChars: { min: 0, max: 10 },
  marginMm: { min: 0, max: 100 },
  pageNumberStart: { min: 1, max: 9999 },
} as const;

export interface StylePageSetup {
  size: StylePageSize;
  orientation: StyleOrientation;
  /** 页边距，单位毫米。 */
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
}

/** 正文与各级标题共用的文字格式。 */
export interface StyleTextFormat {
  /** 中文字体名，如「宋体」。 */
  fontEastAsia: string;
  /** 西文字体名，如「Times New Roman」。 */
  fontLatin: string;
  /** 字号，单位磅；小四为 12，三号为 16。 */
  sizePt: number;
  bold: boolean;
  align: StyleAlignment;
  /** 段前间距，单位磅。 */
  spaceBeforePt: number;
  /** 段后间距，单位磅。 */
  spaceAfterPt: number;
  /** `multiple` 时为行距倍数，`exact` 时为固定行距磅值。 */
  lineSpacingMode: StyleLineSpacingMode;
  lineSpacing: number;
  /** 首行缩进字符数。 */
  firstLineIndentChars: number;
}

export interface StyleHeaderFooter {
  /** 页眉或页脚文字；`null` 表示留空。 */
  text: string | null;
  align: StyleAlignment;
}

export interface StylePageNumber {
  /** 是否在页脚插入页码。 */
  enabled: boolean;
  format: StylePageNumberFormat;
  /** 正文起始页码。 */
  startAt: number;
  /** 前置页（目录等）是否编号；技术标默认不编号，正文从 `startAt` 起编。 */
  frontMatterNumbered: boolean;
}

export interface StyleTemplateConfig {
  page: StylePageSetup;
  body: StyleTextFormat;
  /** 依次为一级、二级、三级标题。 */
  headings: StyleTextFormat[];
  header: StyleHeaderFooter;
  footer: StyleHeaderFooter;
  pageNumber: StylePageNumber;
}

export interface StyleTemplate {
  id: string;
  name: string;
  /** 内置模板不可编辑或删除，只能复制成自定义模板。 */
  builtin: boolean;
  config: StyleTemplateConfig;
  /** 每次保存或内置模板随程序更新都会递增；导出快照锁定当时的配置与版号。 */
  version: number;
  updatedAt: string;
}

/** 省略 `style.id` 表示新建，填写则按该 ID 覆盖。 */
export interface SaveStyleTemplateRequest {
  style: { id?: string; name: string; config: StyleTemplateConfig };
}

export type SaveStyleTemplateResult =
  | { status: "saved"; style: StyleTemplate }
  /** 填写了 `id` 但模板已不存在。 */
  | { status: "not_found" }
  /** 内置模板不能直接编辑。 */
  | { status: "builtin" }
  | {
      status: "invalid";
      reason:
        "malformed" | "name_required" | "field_too_long" | "config_invalid";
      /** 出错的配置项路径，如 `body.sizePt`；请求本身格式错误时没有。 */
      field?: string;
    };

export type CopyStyleTemplateResult =
  { status: "copied"; style: StyleTemplate } | { status: "not_found" };

export type DeleteStyleTemplateResult =
  | { status: "deleted" }
  | { status: "not_found" }
  /** 内置模板不能删除。 */
  | { status: "builtin" };

export type PreviewStyleTemplateResult =
  /** 预览已生成或复用，路径供主进程用系统默认程序打开。 */
  | { status: "ready"; path: string }
  /** 预览已生成，但系统默认程序打不开。 */
  | { status: "open_failed"; path: string }
  | { status: "not_found" };

/** 从 Word 文件读出的样式草稿；尚未入库，保存前由用户核对。 */
export interface StyleTemplateDraft {
  name: string;
  config: StyleTemplateConfig;
}

export type ImportStyleTemplateResult =
  /** `missing` 是未能从文档读出、沿用了基准模板的项目，以及与原文有出入的换算。 */
  | { status: "ready"; draft: StyleTemplateDraft; missing: string[] }
  /** 用户没有选择文件。 */
  | { status: "canceled" }
  /** `unreadable` 是文件读不出来，`not_word` 是包内没有 Word 正文部件。 */
  | { status: "unsupported"; reason: "unreadable" | "not_word" };
