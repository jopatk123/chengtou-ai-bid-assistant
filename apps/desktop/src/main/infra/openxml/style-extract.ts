import { basename } from "node:path";
import {
  STYLE_LIMITS,
  STYLE_PAGE_DIMENSIONS_MM,
  type StyleAlignment,
  type StyleHeaderFooter,
  type StylePageNumber,
  type StylePageNumberFormat,
  type StylePageSetup,
  type StylePageSize,
  type StyleTemplateConfig,
  type StyleTextFormat,
} from "@chengtou/contracts";
import {
  attr,
  child,
  children,
  descendants,
  parseXml,
  wordParagraphText,
  type XmlNode,
} from "./xml-node";

/**
 * 从 Word 文档读出版式配置：纸张、边距、正文与三级标题的样式、页眉页脚和页码。
 * 只读样式表（沿 `basedOn` 链到文档默认值）和最后一个分节设置，不读段落上的直接格式。
 *
 * 取值规则：
 * - 读到的值在契约范围内就用它；
 * - 样式存在但没有设置、而 Word 有明确默认值的项目（间距、缩进、行距、对齐、加粗）按默认值读入；
 * - 没有默认值可依的项目（字体、字号、纸张、页边距）沿用 `base`，并记入 `missing` 供界面提示；
 * - 文档没有定义正文或某级标题样式时，整项沿用 `base` 并记入 `missing`。
 */

/** 一个 Word 文档里与版式有关的部件。 */
export interface StyleSourceParts {
  /** `word/document.xml`。 */
  document: string;
  /** `word/styles.xml`；缺失时传空串。 */
  styles: string;
  /** `word/_rels/document.xml.rels`；缺失时传空串。 */
  relationships: string;
  /** 页眉页脚部件，键是部件文件名（如 `header1.xml`）。 */
  parts: Record<string, string>;
}

export interface ExtractedStyle {
  config: StyleTemplateConfig;
  /** 未能从文档读出而沿用基准配置的项目，以及与原文有出入的换算。 */
  missing: string[];
}

type Margins = Omit<StylePageSetup, "size" | "orientation">;

/** 样式取值的优先级链：样式本身、`basedOn` 逐级向上，最后是文档默认值。 */
interface Level {
  pPr?: XmlNode;
  rPr?: XmlNode;
}

interface PartContent {
  text: string | null;
  align: StyleAlignment | undefined;
  pageField: boolean;
  simplified: boolean;
}

const PAPERS = Object.entries(STYLE_PAGE_DIMENSIONS_MM) as [
  StylePageSize,
  { width: number; height: number },
][];

const MARGINS = [
  ["marginTopMm", "w:top"],
  ["marginRightMm", "w:right"],
  ["marginBottomMm", "w:bottom"],
  ["marginLeftMm", "w:left"],
] as const;

const ALIGNMENTS: Record<string, StyleAlignment> = {
  left: "left",
  start: "left",
  center: "center",
  right: "right",
  end: "right",
  both: "justify",
  distribute: "justify",
};

const PAGE_NUMBER_FORMATS: Record<string, StylePageNumberFormat> = {
  decimal: "arabic",
  lowerRoman: "romanLower",
  upperRoman: "romanUpper",
};

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function inRange(
  value: number | undefined,
  range: { readonly min: number; readonly max: number },
): value is number {
  return (
    value !== undefined &&
    Number.isFinite(value) &&
    value >= range.min &&
    value <= range.max
  );
}

function numeric(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function alignmentOf(value: string | undefined): StyleAlignment | undefined {
  return value === undefined ? undefined : ALIGNMENTS[value];
}

/** 按优先级链取第一个出现的属性元素。 */
function property(
  levels: Level[],
  group: "pPr" | "rPr",
  name: string,
): XmlNode | undefined {
  for (const level of levels) {
    const found = child(level[group], name);
    if (found) return found;
  }
  return undefined;
}

/** 开关属性：元素存在且没有显式关闭即为开启。 */
function isEnabled(node: XmlNode | undefined): boolean {
  if (!node) return false;
  const value = attr(node, "w:val")?.toLowerCase();
  return value !== "0" && value !== "false" && value !== "off";
}

/** 读到的值在契约范围内就用它；读不到或越界时沿用基准并记入 `missing`。 */
function pick<T>(
  missing: string[],
  label: string,
  fallback: T,
  read: () => T | undefined,
  accept: (value: T) => boolean = () => true,
): T {
  const value = read();
  if (value !== undefined && accept(value)) return value;
  missing.push(label);
  return fallback;
}

/** 段前或段后间距：没有设置就是没有间距。 */
function spacingPt(
  missing: string[],
  label: string,
  spacing: XmlNode | undefined,
  name: "w:before" | "w:after",
  fallback: number,
): number {
  const points = numeric(attr(spacing, name));
  if (points === undefined) return 0;
  const value = round(points / 20, 1);
  if (inRange(value, STYLE_LIMITS.spacingPt)) return value;
  missing.push(`${label} · ${name === "w:before" ? "段前间距" : "段后间距"}`);
  return fallback;
}

function textFormat(
  levels: Level[],
  label: string,
  base: StyleTextFormat,
  missing: string[],
): StyleTextFormat {
  // 同一元素可只覆盖一个属性，例如标题改中文字体，西文字体仍沿用正文。
  function inherited(group: "pPr" | "rPr", name: string, keys: string[]) {
    for (const level of levels) {
      const node = child(level[group], name);
      if (node && keys.some((key) => attr(node, key) !== undefined))
        return node;
    }
    return undefined;
  }
  const eastAsia = inherited("rPr", "w:rFonts", [
    "w:eastAsia",
    "w:eastAsiaTheme",
  ]);
  const latin = inherited("rPr", "w:rFonts", [
    "w:ascii",
    "w:hAnsi",
    "w:asciiTheme",
    "w:hAnsiTheme",
  ]);
  const size =
    property(levels, "rPr", "w:sz") ?? property(levels, "rPr", "w:szCs");
  const spacing = (key: string) => inherited("pPr", "w:spacing", [key]);
  const indent = inherited("pPr", "w:ind", [
    "w:firstLineChars",
    "w:firstLine",
    "w:hangingChars",
    "w:hanging",
  ]);

  const fontEastAsia = pick(
    missing,
    `${label} · 中文字体`,
    base.fontEastAsia,
    () => attr(eastAsia, "w:eastAsia")?.trim() || undefined,
  );
  const fontLatin = pick(
    missing,
    `${label} · 西文字体`,
    base.fontLatin,
    () =>
      (attr(latin, "w:ascii") ?? attr(latin, "w:hAnsi"))?.trim() || undefined,
  );
  const sizePt = pick(
    missing,
    `${label} · 字号`,
    base.sizePt,
    () => {
      const halfPoints = numeric(attr(size, "w:val"));
      return halfPoints === undefined ? undefined : round(halfPoints / 2, 1);
    },
    (value) => inRange(value, STYLE_LIMITS.sizePt),
  );

  // 行距：倍数按 line/240，固定值按 line/20；没有设置就是单倍行距。
  const line = numeric(attr(spacing("w:line"), "w:line"));
  const rule = attr(spacing("w:lineRule"), "w:lineRule") ?? "auto";
  let lineSpacingMode = base.lineSpacingMode;
  let lineSpacing = base.lineSpacing;
  if (line === undefined) {
    lineSpacingMode = "multiple";
    lineSpacing = 1;
  } else if (rule === "auto") {
    const multiple = round(line / 240, 2);
    if (inRange(multiple, STYLE_LIMITS.lineSpacingMultiple)) {
      lineSpacingMode = "multiple";
      lineSpacing = multiple;
    } else missing.push(`${label} · 行距`);
  } else {
    const exact = round(line / 20, 1);
    if (inRange(exact, STYLE_LIMITS.lineSpacingExactPt)) {
      lineSpacingMode = "exact";
      lineSpacing = exact;
      // 最小值与固定值的分页表现不同，按固定值导入后提示核对。
      if (rule === "atLeast")
        missing.push(`${label} · 行距（原文为最小值，按固定值导入）`);
    } else missing.push(`${label} · 行距`);
  }

  // 没有任何缩进设置就是没有首行缩进；只有绝对值时按字号折算成字符数。
  const chars = numeric(attr(indent, "w:firstLineChars"));
  const firstLine = numeric(attr(indent, "w:firstLine"));
  let firstLineIndentChars =
    chars !== undefined
      ? round(chars / 100, 2)
      : firstLine !== undefined
        ? round(firstLine / (sizePt * 20), 2)
        : 0;
  if (!inRange(firstLineIndentChars, STYLE_LIMITS.firstLineIndentChars)) {
    missing.push(`${label} · 首行缩进`);
    firstLineIndentChars = base.firstLineIndentChars;
  }

  // 没有对齐设置时 Word 按左对齐显示；设置了但样式模板不支持的值沿用基准。
  const alignment = alignmentOf(
    attr(property(levels, "pPr", "w:jc"), "w:val") ?? "left",
  );
  if (!alignment) missing.push(`${label} · 对齐`);

  return {
    fontEastAsia,
    fontLatin,
    sizePt,
    bold: isEnabled(property(levels, "rPr", "w:b")),
    align: alignment ?? base.align,
    spaceBeforePt: spacingPt(
      missing,
      label,
      spacing("w:before"),
      "w:before",
      base.spaceBeforePt,
    ),
    spaceAfterPt: spacingPt(
      missing,
      label,
      spacing("w:after"),
      "w:after",
      base.spaceAfterPt,
    ),
    lineSpacingMode,
    lineSpacing,
    firstLineIndentChars,
  };
}

function styleLevels(
  byId: Map<string, XmlNode>,
  style: XmlNode | undefined,
  defaults: Level,
): Level[] {
  const levels: Level[] = [];
  const seen = new Set<XmlNode>();
  let current = style;
  while (current && !seen.has(current)) {
    seen.add(current);
    levels.push({ pPr: child(current, "w:pPr"), rPr: child(current, "w:rPr") });
    current = byId.get(attr(child(current, "w:basedOn"), "w:val") ?? "");
  }
  levels.push(defaults);
  return levels;
}

function relationshipTargets(relationships: string): Map<string, string> {
  const targets = new Map<string, string>();
  for (const relation of descendants(parseXml(relationships), "Relationship")) {
    if (attr(relation, "TargetMode") === "External") continue;
    const id = attr(relation, "Id");
    const target = attr(relation, "Target");
    if (id && target) targets.set(id, target);
  }
  return targets;
}

/** 页眉页脚省略默认引用表示沿用上一节。首页、偶数页引用不取代默认引用。 */
function partContent(
  sections: XmlNode[],
  reference: "w:headerReference" | "w:footerReference",
  targets: Map<string, string>,
  parts: Record<string, string>,
): PartContent | undefined {
  const references = sections.flatMap((section) =>
    children(section, reference),
  );
  const chosen =
    references
      .reverse()
      .find((item) => (attr(item, "w:type") ?? "default") === "default") ??
    references[0];
  const target = targets.get(attr(chosen, "r:id") ?? "");
  if (!target || !Object.hasOwn(parts, basename(target))) return undefined;
  const paragraphs = descendants(parseXml(parts[basename(target)]), "w:p");
  if (!paragraphs.length) return undefined;

  // 用 XML 文字不允许的字符暂记域位置，只移除紧挨着页码域的修饰文字。
  const page = "\u0001";
  const total = "\u0002";
  const texts = paragraphs.map((paragraph) =>
    wordParagraphText(paragraph, (code) => {
      if (code === "PAGE") return page;
      if (code === "NUMPAGES" || code === "SECTIONPAGES") return total;
      return "";
    }),
  );
  const raw = texts.map((item) => item.text).join(" ");
  const cleaned = raw
    .replace(
      new RegExp(
        "(?:第\\s*|Page\\s*)?" +
          page +
          "(?:\\s*页)?(?:\\s*(?:[,，、]?\\s*共|/|of)\\s*" +
          total +
          "(?:\\s*页)?)?",
        "gi",
      ),
      "",
    )
    .replaceAll(total, "");
  const text = cleaned.replace(/\s+/g, " ").trim();
  const index = texts.findIndex((item) => item.pageField || item.text.trim());
  return {
    text: text || null,
    align: alignmentOf(
      attr(
        child(child(paragraphs[Math.max(0, index)], "w:pPr"), "w:jc"),
        "w:val",
      ),
    ),
    pageField: texts.some((item) => item.pageField),
    simplified:
      raw.includes(total) || cleaned.trim() !== raw.replaceAll(page, "").trim(),
  };
}

function headerFooter(
  content: PartContent | undefined,
  label: string,
  base: StyleHeaderFooter,
  missing: string[],
): StyleHeaderFooter {
  // 没有页眉页脚部件就是留空，不是缺失。
  if (!content) return { text: null, align: base.align };
  if (content.simplified)
    missing.push(label + "页码样式已简化，不保留总页数和页码修饰文字");
  if (!content.align) missing.push(`${label}对齐`);
  return { text: content.text, align: content.align ?? base.align };
}

/** 四周边距齐全、在契约范围内且版心仍为正时返回，否则返回 `null`。 */
function readMargins(
  section: XmlNode | undefined,
  pageWidth: number,
  pageHeight: number,
): Margins | null {
  const node = child(section, "w:pgMar");
  const [top, right, bottom, left] = MARGINS.map(([, name]) => {
    const twips = numeric(attr(node, name));
    return twips === undefined ? undefined : round((twips * 25.4) / 1440, 1);
  });
  if (
    !inRange(top, STYLE_LIMITS.marginMm) ||
    !inRange(right, STYLE_LIMITS.marginMm) ||
    !inRange(bottom, STYLE_LIMITS.marginMm) ||
    !inRange(left, STYLE_LIMITS.marginMm)
  )
    return null;
  if (left + right >= pageWidth || top + bottom >= pageHeight) return null;
  return {
    marginTopMm: top,
    marginRightMm: right,
    marginBottomMm: bottom,
    marginLeftMm: left,
  };
}

/**
 * 从 Word 文档读出版式配置；读不到或超出契约取值范围的项目沿用 `base`，
 * 并记入 `missing` 供界面提示。
 */
export function extractStyleTemplate(
  parts: StyleSourceParts,
  base: StyleTemplateConfig,
): ExtractedStyle {
  const missing: string[] = [];
  const stylesRoot = child(parseXml(parts.styles), "w:styles");
  const paragraphs = children(stylesRoot, "w:style").filter(
    (style) => (attr(style, "w:type") ?? "paragraph") === "paragraph",
  );
  const byId = new Map(
    paragraphs.map((style) => [attr(style, "w:styleId") ?? "", style]),
  );
  const byName = (pattern: RegExp) =>
    paragraphs.find((style) =>
      pattern.test(attr(child(style, "w:name"), "w:val") ?? ""),
    );
  const docDefaults = child(stylesRoot, "w:docDefaults");
  const defaults: Level = {
    pPr: child(child(docDefaults, "w:pPrDefault"), "w:pPr"),
    rPr: child(child(docDefaults, "w:rPrDefault"), "w:rPr"),
  };

  // 文档没有定义某个样式时整项沿用基准：把标题排成正文的样式对用户没有参考价值。
  const readFormat = (
    style: XmlNode | undefined,
    label: string,
    fallback: StyleTextFormat,
  ): StyleTextFormat => {
    if (!style) {
      missing.push(`${label}（文档未定义该样式）`);
      return fallback;
    }
    return textFormat(
      styleLevels(byId, style, defaults),
      label,
      fallback,
      missing,
    );
  };
  const body = readFormat(
    byId.get("Normal") ??
      byName(/^(normal|正文)$/i) ??
      paragraphs.find((style) => attr(style, "w:default") === "1"),
    "正文",
    base.body,
  );
  const headings = [1, 2, 3].map((level) =>
    readFormat(
      byId.get(`Heading${level}`) ??
        byName(new RegExp(`^(?:heading|标题)\\s*${level}$`, "i")),
      ["一级标题", "二级标题", "三级标题"][level - 1],
      base.headings[level - 1] ?? base.body,
    ),
  );

  const document = child(parseXml(parts.document), "w:document");
  const bodyNode = child(document, "w:body");
  if (parts.document && !bodyNode) throw new Error("缺少 Word 正文");
  // 只取段落分节和末节，排除修订记录里的旧分节属性。
  const sections = descendants(bodyNode, "w:p").flatMap((p) =>
    children(child(p, "w:pPr"), "w:sectPr"),
  );
  sections.push(...children(bodyNode, "w:sectPr"));
  const section = sections.at(-1);
  const paper = child(section, "w:pgSz");
  const width = numeric(attr(paper, "w:w"));
  const height = numeric(attr(paper, "w:h"));
  const foundPaper =
    width === undefined || height === undefined
      ? undefined
      : PAPERS.find(([, size]) => {
          const long = (Math.max(width, height) * 25.4) / 1440;
          const short = (Math.min(width, height) * 25.4) / 1440;
          return (
            Math.abs(long - size.height) <= 2 &&
            Math.abs(short - size.width) <= 2
          );
        });
  const landscape =
    attr(paper, "w:orient") === "landscape" ||
    (width !== undefined && height !== undefined && width > height);
  if (!foundPaper) missing.push("纸张");
  const size = foundPaper?.[0] ?? base.page.size;
  const paperSize = STYLE_PAGE_DIMENSIONS_MM[size];
  const pageWidth = landscape ? paperSize.height : paperSize.width;
  const pageHeight = landscape ? paperSize.width : paperSize.height;
  const margins = readMargins(section, pageWidth, pageHeight);
  if (!margins) missing.push("页边距");
  const page: StylePageSetup = {
    size,
    orientation: landscape ? "landscape" : "portrait",
    ...(margins ?? {
      marginTopMm: base.page.marginTopMm,
      marginRightMm: base.page.marginRightMm,
      marginBottomMm: base.page.marginBottomMm,
      marginLeftMm: base.page.marginLeftMm,
    }),
  };

  const targets = relationshipTargets(parts.relationships);
  const header = partContent(
    sections,
    "w:headerReference",
    targets,
    parts.parts,
  );
  const footer = partContent(
    sections,
    "w:footerReference",
    targets,
    parts.parts,
  );

  let pageNumber: StylePageNumber;
  if (footer?.pageField || header?.pageField) {
    // 样式只在页脚插页码；原文页码在页眉时仍启用页脚页码并提示。
    if (!footer?.pageField)
      missing.push("页码位置（原文在页眉，已改为页脚页码）");
    const numbering = child(section, "w:pgNumType");
    const fmt = attr(numbering, "w:fmt");
    const start = numeric(attr(numbering, "w:start"));
    if (fmt !== undefined && !PAGE_NUMBER_FORMATS[fmt])
      missing.push("页码格式");
    const front = sections.slice(0, 1);
    const frontMatterNumbered =
      sections.length > 1 &&
      (partContent(front, "w:footerReference", targets, parts.parts)
        ?.pageField === true ||
        partContent(front, "w:headerReference", targets, parts.parts)
          ?.pageField === true);
    pageNumber = {
      enabled: true,
      // 没有编号设置时 Word 按阿拉伯数字、从 1 起编。
      format:
        fmt === undefined ? "arabic" : (PAGE_NUMBER_FORMATS[fmt] ?? "arabic"),
      startAt:
        Number.isInteger(start) && inRange(start, STYLE_LIMITS.pageNumberStart)
          ? start
          : 1,
      frontMatterNumbered,
    };
  } else {
    pageNumber = { ...base.pageNumber, enabled: false };
  }

  return {
    config: {
      page,
      body,
      headings,
      header: headerFooter(header, "页眉", base.header, missing),
      footer: headerFooter(footer, "页脚", base.footer, missing),
      pageNumber,
    },
    missing,
  };
}
