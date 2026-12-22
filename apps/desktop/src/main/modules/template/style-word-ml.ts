import {
  STYLE_PAGE_DIMENSIONS_MM,
  type StyleAlignment,
  type StyleHeaderFooter,
  type StylePageNumber,
  type StylePageNumberFormat,
  type StyleTemplateConfig,
  type StyleTextFormat,
} from "@chengtou/contracts";
import { assertDocumentText } from "../analysis/document-text";
import { wordNamespaces, wordRun } from "../export/draft-word-ml";

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

/** 页眉页脚到纸张边的距离上限；页边距更小时取其一半，保证不压到正文。 */
const HEADER_FOOTER_TWIPS = 720;

const ALIGNMENT: Record<StyleAlignment, string> = {
  left: "left",
  center: "center",
  right: "right",
  justify: "both",
};

const PAGE_NUMBER_FORMAT: Record<StylePageNumberFormat, string> = {
  arabic: "decimal",
  romanLower: "lowerRoman",
  romanUpper: "upperRoman",
};

/** 1 毫米 = 1440/25.4 缇，1 磅 = 20 缇。 */
function twipsFromMm(mm: number) {
  return Math.round((mm * 1440) / 25.4);
}

function twipsFromPt(pt: number) {
  return Math.round(pt * 20);
}

function attribute(value: string): string {
  assertDocumentText(value);
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export interface StylePageTwips {
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** 版心宽度，表格和页眉页脚制表位按它计算。 */
  textWidth: number;
}

/** 纸张与页边距换算成缇；横向时宽高互换。 */
export function stylePageTwips(config: StyleTemplateConfig): StylePageTwips {
  const paper = STYLE_PAGE_DIMENSIONS_MM[config.page.size];
  const landscape = config.page.orientation === "landscape";
  const width = twipsFromMm(landscape ? paper.height : paper.width);
  const height = twipsFromMm(landscape ? paper.width : paper.height);
  const top = twipsFromMm(config.page.marginTopMm);
  const right = twipsFromMm(config.page.marginRightMm);
  const bottom = twipsFromMm(config.page.marginBottomMm);
  const left = twipsFromMm(config.page.marginLeftMm);
  return {
    width,
    height,
    top,
    right,
    bottom,
    left,
    textWidth: width - left - right,
  };
}

function runProperties(format: StyleTextFormat): string {
  const size = Math.round(format.sizePt * 2);
  const latin = attribute(format.fontLatin);
  return (
    `<w:rFonts w:ascii="${latin}" w:hAnsi="${latin}" w:eastAsia="${attribute(format.fontEastAsia)}"/>` +
    `${format.bold ? "<w:b/><w:bCs/>" : ""}` +
    `<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`
  );
}

/** 元素顺序按 WordprocessingML 的 pPr 规定：spacing、ind、jc。 */
function paragraphProperties(format: StyleTextFormat): string {
  const line =
    format.lineSpacingMode === "exact"
      ? `w:line="${twipsFromPt(format.lineSpacing)}" w:lineRule="exact"`
      : `w:line="${Math.round(240 * format.lineSpacing)}" w:lineRule="auto"`;
  const chars = format.firstLineIndentChars;
  // 标题基于正文样式，必须显式清零才能取消正文的首行缩进。
  const indent =
    chars > 0
      ? `<w:ind w:firstLineChars="${Math.round(chars * 100)}" w:firstLine="${Math.round(chars * twipsFromPt(format.sizePt))}"/>`
      : '<w:ind w:firstLineChars="0" w:firstLine="0"/>';
  return (
    `<w:spacing w:before="${twipsFromPt(format.spaceBeforePt)}" w:after="${twipsFromPt(format.spaceAfterPt)}" ${line}/>` +
    `${indent}<w:jc w:val="${ALIGNMENT[format.align]}"/>`
  );
}

function headerFooterStyle(styleId: "Header" | "Footer", name: string): string {
  return (
    `<w:style w:type="paragraph" w:styleId="${styleId}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>` +
    '<w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:firstLineChars="0" w:firstLine="0"/></w:pPr></w:style>'
  );
}

/**
 * 样式表：正文为默认样式，三级标题带大纲级别，供目录页按标题生成。
 * 页眉页脚沿用正文字体，只取消缩进和段间距。
 * `additional` 是调用方追加的样式定义，接在标题样式之后、文档根元素之内。
 */
export function styleStylesXml(
  config: StyleTemplateConfig,
  additional = "",
  legacy = false,
): string {
  // Word 样式里的加粗会切换父样式的状态。正文加粗时，标题独立定义自己的格式。
  const headingBase =
    legacy || !config.body.bold ? '<w:basedOn w:val="Normal"/>' : "";
  const tableText = legacy
    ? ""
    : '<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/>' +
      '<w:pPr><w:ind w:firstLineChars="0" w:firstLine="0"/></w:pPr></w:style>';
  const headings = config.headings
    .map(
      (format, index) =>
        `<w:style w:type="paragraph" w:styleId="Heading${index + 1}"><w:name w:val="heading ${index + 1}"/>` +
        `${headingBase}<w:next w:val="Normal"/>` +
        `<w:pPr><w:keepNext/><w:keepLines/>${paragraphProperties(format)}<w:outlineLvl w:val="${index}"/></w:pPr>` +
        `<w:rPr>${runProperties(format)}</w:rPr></w:style>`,
    )
    .join("");
  return (
    `${xml}<w:styles xmlns:w="${wordNamespaces.w}">` +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
    `<w:pPr>${paragraphProperties(config.body)}</w:pPr><w:rPr>${runProperties(config.body)}</w:rPr></w:style>` +
    headings +
    tableText +
    headerFooterStyle("Header", "header") +
    headerFooterStyle("Footer", "footer") +
    additional +
    "</w:styles>"
  );
}

/**
 * 分节属性：纸张、页边距、页眉页脚引用与页码编号；元素顺序按 sectPr 规定。
 * 前置节（目录等正文之前的页面）另起一页，页码只在样式要求前置页编号时从 1 起编；
 * 正文节始终从样式配置的起始页码起编。
 */
export function styleSectionProperties(
  config: StyleTemplateConfig,
  references: { header?: string; footer?: string } = {},
  options: { frontMatter?: boolean; legacy?: boolean } = {},
): string {
  const page = stylePageTwips(config);
  const header = references.header
    ? `<w:headerReference w:type="default" r:id="${references.header}"/>`
    : "";
  const footer = references.footer
    ? `<w:footerReference w:type="default" r:id="${references.footer}"/>`
    : "";
  const orientation =
    config.page.orientation === "landscape" ? ' w:orient="landscape"' : "";
  const edge = Math.min(HEADER_FOOTER_TWIPS, Math.floor(page.top / 2));
  const bottomEdge = options.legacy
    ? edge
    : Math.min(HEADER_FOOTER_TWIPS, Math.floor(page.bottom / 2));
  const frontMatter = options.frontMatter === true;
  const numbered =
    config.pageNumber.enabled &&
    (!frontMatter || config.pageNumber.frontMatterNumbered);
  const start = frontMatter ? 1 : config.pageNumber.startAt;
  const numbering = numbered
    ? `<w:pgNumType w:fmt="${PAGE_NUMBER_FORMAT[config.pageNumber.format]}" w:start="${start}"/>`
    : "";
  return (
    `<w:sectPr>${header}${footer}${frontMatter ? '<w:type w:val="nextPage"/>' : ""}` +
    `<w:pgSz w:w="${page.width}" w:h="${page.height}"${orientation}/>` +
    `<w:pgMar w:top="${page.top}" w:right="${page.right}" w:bottom="${page.bottom}" w:left="${page.left}" w:header="${edge}" w:footer="${bottomEdge}" w:gutter="0"/>` +
    `${numbering}</w:sectPr>`
  );
}

/** 页眉部件；页眉留空时不生成部件。 */
export function styleHeaderXml(header: StyleHeaderFooter): string | null {
  if (header.text === null) return null;
  return (
    `${xml}<w:hdr xmlns:w="${wordNamespaces.w}">` +
    `<w:p><w:pPr><w:pStyle w:val="Header"/><w:jc w:val="${ALIGNMENT[header.align]}"/></w:pPr>${wordRun(header.text)}</w:p>` +
    "</w:hdr>"
  );
}

/** 页脚部件；页脚留空且不插页码时不生成部件。 */
export function styleFooterXml(
  footer: StyleHeaderFooter,
  pageNumber: StylePageNumber,
  legacy = false,
): string | null {
  if (footer.text === null && !pageNumber.enabled) return null;
  const text = footer.text === null ? "" : wordRun(footer.text);
  const separator =
    footer.text === null || (!legacy && !pageNumber.enabled)
      ? ""
      : "<w:r><w:tab/></w:r>";
  // 页码用 PAGE 域，打开时由办公软件按实际分页更新；缓存值写起始页码。
  const number = pageNumber.enabled
    ? '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      `<w:r><w:t>${pageNumber.startAt}</w:t></w:r>` +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    : "";
  return (
    `${xml}<w:ftr xmlns:w="${wordNamespaces.w}">` +
    `<w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="${ALIGNMENT[footer.align]}"/></w:pPr>${text}${separator}${number}</w:p>` +
    "</w:ftr>"
  );
}
