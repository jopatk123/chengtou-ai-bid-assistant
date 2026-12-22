import {
  STYLE_ALIGNMENTS,
  STYLE_HEADING_LEVELS,
  STYLE_LIMITS,
  STYLE_LINE_SPACING_MODES,
  STYLE_ORIENTATIONS,
  STYLE_PAGE_DIMENSIONS_MM,
  STYLE_PAGE_NUMBER_FORMATS,
  STYLE_PAGE_SIZES,
  type SaveStyleTemplateResult,
  type StyleAlignment,
  type StyleHeaderFooter,
  type StyleLineSpacingMode,
  type StyleOrientation,
  type StylePageNumber,
  type StylePageNumberFormat,
  type StylePageSetup,
  type StylePageSize,
  type StyleTemplateConfig,
  type StyleTextFormat,
} from "@chengtou/contracts";
import { isDocumentCharacter } from "../analysis/document-text";
import { entryId, isRecord, nameText, plainText } from "./field-rules";

type Invalid = Extract<SaveStyleTemplateResult, { status: "invalid" }>;
type Range = { readonly min: number; readonly max: number };

export type NormalizedStyleTemplate = {
  /** `null` 表示新建。 */
  id: string | null;
  name: string;
  config: StyleTemplateConfig;
};

export type NormalizeStyleTemplateResult =
  { status: "ready"; style: NormalizedStyleTemplate } | Invalid;

/** 配置项解析结果；失败时带出错的配置项路径，供界面定位。 */
type Parsed<T> = { ok: true; value: T } | { ok: false; failure: Invalid };

function ok<T>(value: T): Parsed<T> {
  return { ok: true, value };
}

function fail(field: string): { ok: false; failure: Invalid } {
  return {
    ok: false,
    failure: { status: "invalid", reason: "config_invalid", field },
  };
}

function enumValue<T extends string>(
  value: unknown,
  values: readonly T[],
  field: string,
): Parsed<T> {
  return typeof value === "string" &&
    (values as readonly string[]).includes(value)
    ? ok(value as T)
    : fail(field);
}

function numberInRange(
  value: unknown,
  range: Range,
  field: string,
): Parsed<number> {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= range.min &&
    value <= range.max
    ? ok(value)
    : fail(field);
}

function integerInRange(
  value: unknown,
  range: Range,
  field: string,
): Parsed<number> {
  if (typeof value !== "number" || !Number.isInteger(value)) return fail(field);
  return numberInRange(value, range, field);
}

function booleanValue(value: unknown, field: string): Parsed<boolean> {
  return typeof value === "boolean" ? ok(value) : fail(field);
}

function writable(text: string) {
  return Array.from(text).every((char) =>
    isDocumentCharacter(char.codePointAt(0)!),
  );
}

/** 字体名：必填，不超过名称长度上限。 */
function fontName(value: unknown, field: string): Parsed<string> {
  const name = nameText(value);
  return name.ok && writable(name.text) ? ok(name.text) : fail(field);
}

/** 页眉页脚文字：可留空，非空时不超过字段长度上限。 */
function optionalText(value: unknown, field: string): Parsed<string | null> {
  const text = plainText(value);
  return text.ok && (!text.text || writable(text.text))
    ? ok(text.text)
    : fail(field);
}

function textFormat(value: unknown, field: string): Parsed<StyleTextFormat> {
  if (!isRecord(value)) return fail(field);
  const fontEastAsia = fontName(value.fontEastAsia, `${field}.fontEastAsia`);
  if (!fontEastAsia.ok) return fontEastAsia;
  const fontLatin = fontName(value.fontLatin, `${field}.fontLatin`);
  if (!fontLatin.ok) return fontLatin;
  const sizePt = numberInRange(
    value.sizePt,
    STYLE_LIMITS.sizePt,
    `${field}.sizePt`,
  );
  if (!sizePt.ok) return sizePt;
  const bold = booleanValue(value.bold, `${field}.bold`);
  if (!bold.ok) return bold;
  const align = enumValue<StyleAlignment>(
    value.align,
    STYLE_ALIGNMENTS,
    `${field}.align`,
  );
  if (!align.ok) return align;
  const spaceBeforePt = numberInRange(
    value.spaceBeforePt,
    STYLE_LIMITS.spacingPt,
    `${field}.spaceBeforePt`,
  );
  if (!spaceBeforePt.ok) return spaceBeforePt;
  const spaceAfterPt = numberInRange(
    value.spaceAfterPt,
    STYLE_LIMITS.spacingPt,
    `${field}.spaceAfterPt`,
  );
  if (!spaceAfterPt.ok) return spaceAfterPt;
  const lineSpacingMode = enumValue<StyleLineSpacingMode>(
    value.lineSpacingMode,
    STYLE_LINE_SPACING_MODES,
    `${field}.lineSpacingMode`,
  );
  if (!lineSpacingMode.ok) return lineSpacingMode;
  // 行距取值范围取决于模式：倍数与固定磅值不是同一种量纲。
  const lineSpacing = numberInRange(
    value.lineSpacing,
    lineSpacingMode.value === "exact"
      ? STYLE_LIMITS.lineSpacingExactPt
      : STYLE_LIMITS.lineSpacingMultiple,
    `${field}.lineSpacing`,
  );
  if (!lineSpacing.ok) return lineSpacing;
  const firstLineIndentChars = numberInRange(
    value.firstLineIndentChars,
    STYLE_LIMITS.firstLineIndentChars,
    `${field}.firstLineIndentChars`,
  );
  if (!firstLineIndentChars.ok) return firstLineIndentChars;
  return ok({
    fontEastAsia: fontEastAsia.value,
    fontLatin: fontLatin.value,
    sizePt: sizePt.value,
    bold: bold.value,
    align: align.value,
    spaceBeforePt: spaceBeforePt.value,
    spaceAfterPt: spaceAfterPt.value,
    lineSpacingMode: lineSpacingMode.value,
    lineSpacing: lineSpacing.value,
    firstLineIndentChars: firstLineIndentChars.value,
  });
}

function pageSetup(value: unknown): Parsed<StylePageSetup> {
  if (!isRecord(value)) return fail("page");
  const size = enumValue<StylePageSize>(
    value.size,
    STYLE_PAGE_SIZES,
    "page.size",
  );
  if (!size.ok) return size;
  const orientation = enumValue<StyleOrientation>(
    value.orientation,
    STYLE_ORIENTATIONS,
    "page.orientation",
  );
  if (!orientation.ok) return orientation;
  const marginTopMm = numberInRange(
    value.marginTopMm,
    STYLE_LIMITS.marginMm,
    "page.marginTopMm",
  );
  if (!marginTopMm.ok) return marginTopMm;
  const marginRightMm = numberInRange(
    value.marginRightMm,
    STYLE_LIMITS.marginMm,
    "page.marginRightMm",
  );
  if (!marginRightMm.ok) return marginRightMm;
  const marginBottomMm = numberInRange(
    value.marginBottomMm,
    STYLE_LIMITS.marginMm,
    "page.marginBottomMm",
  );
  if (!marginBottomMm.ok) return marginBottomMm;
  const marginLeftMm = numberInRange(
    value.marginLeftMm,
    STYLE_LIMITS.marginMm,
    "page.marginLeftMm",
  );
  if (!marginLeftMm.ok) return marginLeftMm;

  // 版心必须留出正的宽高，否则办公软件会拒绝该分节设置。
  const paper = STYLE_PAGE_DIMENSIONS_MM[size.value];
  const width = orientation.value === "landscape" ? paper.height : paper.width;
  const height = orientation.value === "landscape" ? paper.width : paper.height;
  if (
    marginLeftMm.value + marginRightMm.value >= width ||
    marginTopMm.value + marginBottomMm.value >= height
  )
    return fail("page");

  return ok({
    size: size.value,
    orientation: orientation.value,
    marginTopMm: marginTopMm.value,
    marginRightMm: marginRightMm.value,
    marginBottomMm: marginBottomMm.value,
    marginLeftMm: marginLeftMm.value,
  });
}

function headingFormats(value: unknown): Parsed<StyleTextFormat[]> {
  if (!Array.isArray(value) || value.length !== STYLE_HEADING_LEVELS)
    return fail("headings");
  const headings: StyleTextFormat[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const heading = textFormat(value[index], `headings.${index}`);
    if (!heading.ok) return heading;
    headings.push(heading.value);
  }
  return ok(headings);
}

function headerFooter(
  value: unknown,
  field: string,
): Parsed<StyleHeaderFooter> {
  if (!isRecord(value)) return fail(field);
  const text = optionalText(value.text, `${field}.text`);
  if (!text.ok) return text;
  const align = enumValue<StyleAlignment>(
    value.align,
    STYLE_ALIGNMENTS,
    `${field}.align`,
  );
  if (!align.ok) return align;
  return ok({ text: text.value, align: align.value });
}

function pageNumber(value: unknown): Parsed<StylePageNumber> {
  if (!isRecord(value)) return fail("pageNumber");
  const enabled = booleanValue(value.enabled, "pageNumber.enabled");
  if (!enabled.ok) return enabled;
  const format = enumValue<StylePageNumberFormat>(
    value.format,
    STYLE_PAGE_NUMBER_FORMATS,
    "pageNumber.format",
  );
  if (!format.ok) return format;
  const startAt = integerInRange(
    value.startAt,
    STYLE_LIMITS.pageNumberStart,
    "pageNumber.startAt",
  );
  if (!startAt.ok) return startAt;
  const frontMatterNumbered = booleanValue(
    value.frontMatterNumbered,
    "pageNumber.frontMatterNumbered",
  );
  if (!frontMatterNumbered.ok) return frontMatterNumbered;
  return ok({
    enabled: enabled.value,
    format: format.value,
    startAt: startAt.value,
    frontMatterNumbered: frontMatterNumbered.value,
  });
}

/**
 * 校验并规整样式配置。只读取约定的字段，多余的键一律忽略，
 * 入库的配置因此总是规范形状。
 */
export function normalizeStyleTemplateConfig(
  value: unknown,
): Parsed<StyleTemplateConfig> {
  if (!isRecord(value)) return fail("config");
  const page = pageSetup(value.page);
  if (!page.ok) return page;
  const body = textFormat(value.body, "body");
  if (!body.ok) return body;
  const headings = headingFormats(value.headings);
  if (!headings.ok) return headings;
  const header = headerFooter(value.header, "header");
  if (!header.ok) return header;
  const footer = headerFooter(value.footer, "footer");
  if (!footer.ok) return footer;
  const numbers = pageNumber(value.pageNumber);
  if (!numbers.ok) return numbers;
  return ok({
    page: page.value,
    body: body.value,
    headings: headings.value,
    header: header.value,
    footer: footer.value,
    pageNumber: numbers.value,
  });
}

/** 校验并规整样式模板保存请求；`style.id` 是否存在由写入模块核对。 */
export function normalizeSaveStyleTemplateRequest(
  request: unknown,
): NormalizeStyleTemplateResult {
  if (!isRecord(request) || !isRecord(request.style))
    return { status: "invalid", reason: "malformed" };
  const style = request.style;
  let id: string | null = null;
  if (style.id !== undefined && style.id !== null) {
    const parsed = entryId(style.id);
    if (!parsed) return { status: "invalid", reason: "malformed" };
    id = parsed;
  }
  const name = nameText(style.name);
  if (!name.ok) return { status: "invalid", reason: name.reason };
  const config = normalizeStyleTemplateConfig(style.config);
  if (!config.ok) return config.failure;
  return {
    status: "ready",
    style: { id, name: name.text, config: config.value },
  };
}
