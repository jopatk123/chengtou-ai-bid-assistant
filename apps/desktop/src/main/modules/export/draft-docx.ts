import {
  draftChapterPending,
  draftChapterNeedsAttention,
  legacyChapterNeedsAttention,
  colonMarkerNeedsAttention,
  type DraftExportMode,
  type RuleTable,
  type StyleTemplateConfig,
  type TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import { ruleTableWordXml } from "../business/rule-table-word-ml";
import JSZip from "jszip";
import {
  draftParagraph as paragraph,
  wordBookmark,
  wordNamespaces,
  wordParagraph,
  wordRun,
} from "./draft-word-ml";
import {
  draftTocAnchors,
  tocParagraphs,
  verifyDraftToc,
  type DraftTocAnchor,
} from "./draft-toc";
import {
  sectionWordXml,
  type SectionImage,
} from "../../infra/content/section-word-ml";
import { readImageInfo } from "../../infra/files/image-info";
import {
  styleFooterXml,
  styleHeaderXml,
  stylePageTwips,
  styleSectionProperties,
  styleStylesXml,
  type StylePageTwips,
} from "../template/style-word-ml";

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relationNs =
  "http://schemas.openxmlformats.org/package/2006/relationships";
const mimePrefix =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.";

/** Word 能直接嵌入的图片格式；其余格式按无法导出处理。 */
const imageParts: Readonly<
  Record<string, { extension: string; contentType: string }>
> = {
  png: { extension: "png", contentType: "image/png" },
  jpeg: { extension: "jpg", contentType: "image/jpeg" },
  gif: { extension: "gif", contentType: "image/gif" },
  bmp: { extension: "bmp", contentType: "image/bmp" },
};

/** 按字节识别图片；格式不是 Word 能直接嵌入的四种之一时返回 `null`。 */
export function draftEmbeddableImage(bytes: Uint8Array) {
  const info = readImageInfo(bytes);
  return info && imageParts[info.format] ? info : null;
}

export const MAX_DRAFT_BYTES = 64 * 1024 * 1024;

const EMU_PER_PIXEL = 9525;
const EMU_PER_TWIP = 635;
const PAGE_WIDTH = 11906;
const PAGE_HEIGHT = 16838;
const PAGE_MARGIN = 1440;

/** 样式加入快照之前的内置版式：A4、四边 1 英寸；历史快照重导仍按它逐字节复现。 */
const LEGACY_PAGE: StylePageTwips = {
  width: PAGE_WIDTH,
  height: PAGE_HEIGHT,
  top: PAGE_MARGIN,
  right: PAGE_MARGIN,
  bottom: PAGE_MARGIN,
  left: PAGE_MARGIN,
  textWidth: PAGE_WIDTH - 2 * PAGE_MARGIN,
};

const LEGACY_PAGE_SETUP =
  `<w:pgSz w:w="${PAGE_WIDTH}" w:h="${PAGE_HEIGHT}"/>` +
  `<w:pgMar w:top="${PAGE_MARGIN}" w:right="${PAGE_MARGIN}" w:bottom="${PAGE_MARGIN}" w:left="${PAGE_MARGIN}" w:header="720" w:footer="720" w:gutter="0"/>`;

/** 内置版式的分节属性；前置节另起一页。 */
function legacySection(frontMatter: boolean): string {
  return `<w:sectPr>${frontMatter ? '<w:type w:val="nextPage"/>' : ""}${LEGACY_PAGE_SETUP}</w:sectPr>`;
}

/** 内置版式下的目录标题样式：不带大纲级别，不会被目录域收进目录。 */
const LEGACY_TOC_TITLE =
  '<w:style w:type="paragraph" w:styleId="TocTitle"><w:name w:val="Toc Title"/><w:basedOn w:val="Normal"/>' +
  '<w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:jc w:val="center"/></w:pPr>' +
  '<w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>';

/** 草稿按 contain 等比缩放：不超过版心，也不放大到超过原始像素尺寸。 */
function contain(widthPx: number, heightPx: number, page: StylePageTwips) {
  const width = widthPx * EMU_PER_PIXEL;
  const height = heightPx * EMU_PER_PIXEL;
  const scale = Math.min(
    1,
    (page.textWidth * EMU_PER_TWIP) / width,
    ((page.height - page.top - page.bottom) * EMU_PER_TWIP) / height,
  );
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

/**
 * 套用样式模板时草稿自带的辅助样式，跟随模板正文字号缩放：
 * 草稿标题放大加粗居中，说明与图注缩小居中。
 * 目录标题只在写目录页时加入，且不带大纲级别，不会被目录域收进目录。
 */
function auxiliaryStyles(config: StyleTemplateConfig, toc: boolean): string {
  const size = (points: number) => Math.round(points * 2);
  const reset = '<w:ind w:firstLineChars="0" w:firstLine="0"/>';
  const title = size(config.body.sizePt + 6);
  const note = size(config.body.sizePt - 2);
  const caption = size(config.body.sizePt - 1.5);
  const tocTitle = size(config.body.sizePt + 3);
  return (
    '<w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/>' +
    `<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/>${reset}<w:jc w:val="center"/></w:pPr>` +
    `<w:rPr><w:b/><w:sz w:val="${title}"/><w:szCs w:val="${title}"/></w:rPr></w:style>` +
    '<w:style w:type="paragraph" w:styleId="DraftNote"><w:name w:val="Draft Note"/><w:basedOn w:val="Normal"/>' +
    `<w:rPr><w:i/><w:color w:val="555555"/><w:sz w:val="${note}"/><w:szCs w:val="${note}"/></w:rPr></w:style>` +
    '<w:style w:type="paragraph" w:styleId="FigureCaption"><w:name w:val="Figure Caption"/><w:basedOn w:val="Normal"/>' +
    `<w:pPr><w:keepNext/><w:spacing w:before="80" w:after="160"/>${reset}<w:jc w:val="center"/></w:pPr>` +
    `<w:rPr><w:sz w:val="${caption}"/><w:szCs w:val="${caption}"/></w:rPr></w:style>` +
    (toc
      ? '<w:style w:type="paragraph" w:styleId="TocTitle"><w:name w:val="Toc Title"/><w:basedOn w:val="Normal"/>' +
        `<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/>${reset}<w:jc w:val="center"/></w:pPr>` +
        `<w:rPr><w:b/><w:sz w:val="${tocTitle}"/><w:szCs w:val="${tocTitle}"/></w:rPr></w:style>`
      : "")
  );
}

/** 前置页：草稿说明；写目录页时接目录标题、目录域和正文起始页的页码引用。 */
function frontMatter(
  snapshot: TechnicalDraftSnapshot,
  anchors: readonly DraftTocAnchor[],
  mode: DraftExportMode = "draft",
): string {
  if (snapshot.format !== "technical-draft-v1")
    throw new Error("不支持的技术草稿快照格式。");
  // 正文独立分节且明确设置阿拉伯起始页时，首章页码由模板决定。
  const numbering = snapshot.style?.config.pageNumber;
  const startPage =
    snapshot.headingLayout === "single-number-v2" &&
    numbering?.enabled &&
    numbering.format === "arabic"
      ? numbering.startAt
      : undefined;
  if (mode === "final") {
    return (
      paragraph(
        snapshot.business?.layout ? "投标文件" : "技术标",
        "DraftTitle",
      ) +
      paragraph(snapshot.projectName) +
      (snapshot.toc ? tocParagraphs(anchors, startPage) : "")
    );
  }
  const missing = snapshot.chapters.filter(
    !snapshot.headingLayout
      ? draftChapterPending
      : snapshot.countFreeformMarkers
        ? draftChapterNeedsAttention
        : snapshot.countUnverified
          ? colonMarkerNeedsAttention
          : legacyChapterNeedsAttention,
  ).length;
  const blocks = [
    paragraph(
      snapshot.business?.layout ? "投标文件合册草稿" : "技术标草稿",
      "DraftTitle",
    ),
    paragraph(snapshot.projectName),
    paragraph(
      `投标范围 V${snapshot.scopeVersion}。内部核对用，不可作为定稿。`,
      "DraftNote",
    ),
    paragraph(
      snapshot.toc
        ? `待补齐或复核章节：${missing}。目录与页码是域，需在 WPS 更新域后核对；排版与分页以目标办公软件为准。`
        : `待补齐或复核章节：${missing}。本文未生成目录页码，排版与分页须在目标办公软件核对。`,
      "DraftNote",
    ),
  ];
  if (snapshot.toc) blocks.push(tocParagraphs(anchors, startPage));
  return blocks.join("");
}

/** 正文：按目录顺序写章节，标题带大纲级别；写目录页时每个标题带书签。 */
function chapterParagraphs(
  snapshot: TechnicalDraftSnapshot,
  resolveImage: ((assetId: string) => SectionImage | null) | undefined,
  textWidth: number,
  anchors: readonly DraftTocAnchor[],
  mode: DraftExportMode = "draft",
  ruleTables: readonly RuleTable[] = [],
): string {
  const bookmarkByChapter = new Map(
    snapshot.chapters.map((chapter, index) => [
      chapter.id,
      anchors[index]?.name,
    ]),
  );
  const bookmarks = new Map(
    [...bookmarkByChapter.entries()].filter(
      (entry): entry is [string, string] => Boolean(entry[1]),
    ),
  );
  const tablesByChapter = new Map<string, RuleTable[]>();
  for (const table of ruleTables) {
    const list = tablesByChapter.get(table.chapterNodeId) ?? [];
    list.push(table);
    tablesByChapter.set(table.chapterNodeId, list);
  }
  const used = new Set<string>();
  const blocks: string[] = [];
  snapshot.chapters.forEach((chapter, index) => {
    const style =
      chapter.depth === 3
        ? "Heading3"
        : chapter.depth === 2
          ? "Heading2"
          : "Heading1";
    const title = snapshot.headingLayout
      ? chapter.title.replace(
          /^(?:[一二三四五六七八九十百零〇]+、|第[一二三四五六七八九十百零〇0-9]+章[、：:]?|\d+、|\d+(?:\.\d+)*[.．](?!\d))\s*(?=\S)/u,
          "",
        )
      : chapter.title;
    const heading = wordRun(`${chapter.number ?? index + 1}. ${title}`);
    const anchor = anchors[index];
    blocks.push(
      wordParagraph(
        anchor ? wordBookmark(anchor.id, anchor.name, heading) : heading,
        style,
      ),
    );
    if (chapter.status === "container") return;
    if (chapter.status === "ready") {
      if (chapter.contentHtml !== undefined) {
        blocks.push(
          sectionWordXml(
            chapter.contentHtml,
            resolveImage,
            textWidth,
            snapshot.styleLayout,
          ),
        );
      } else {
        for (const text of chapter.paragraphs) blocks.push(paragraph(text));
      }
      // 内部核对用的出处保留在快照和草稿中。
      if (mode !== "final") {
        const label = chapter.bodyVersionId ? "原草稿依据" : "依据";
        const sources =
          chapter.sourceLabels?.join("、") || chapter.source.label;
        blocks.push(paragraph(`${label}：${sources}`, "DraftNote"));
      }
    } else {
      blocks.push(
        paragraph(
          chapter.status === "stale"
            ? "【待复核】旧正文未纳入本次草稿。"
            : "【待填写】本章尚无采用的正文。",
          "DraftNote",
        ),
      );
    }
    for (const table of tablesByChapter.get(chapter.id) ?? []) {
      used.add(table.id);
      blocks.push(ruleTableWordXml(table, bookmarks));
    }
  });
  // 挂在未导出章节上的规则表仍输出，页码域在缺书签时写占位。
  for (const table of ruleTables) {
    if (used.has(table.id)) continue;
    blocks.push(ruleTableWordXml(table, bookmarks));
  }
  return blocks.join("");
}

export function technicalDraftParagraphs(
  snapshot: TechnicalDraftSnapshot,
  resolveImage?: (assetId: string) => SectionImage | null,
  textWidth: number = LEGACY_PAGE.textWidth,
  ruleTables: readonly RuleTable[] = [],
): string {
  const anchors = snapshot.toc ? draftTocAnchors(snapshot.chapters) : [];
  return (
    frontMatter(snapshot, anchors) +
    chapterParagraphs(
      snapshot,
      resolveImage,
      textWidth,
      anchors,
      "draft",
      ruleTables,
    )
  );
}

type EmbeddedImage = {
  relationshipId: string;
  part: string;
  extension: string;
  contentType: string;
  bytes: Uint8Array;
  width: number;
  height: number;
};

/**
 * 读取正文引用的图片字节并生成草稿包。读不到、识别不出或格式不能嵌入时，
 * 对应位置写占位段落；图片格式与尺寸一律按字节重新识别，不采信调用方的声明。
 */
export async function buildTechnicalDraftDocx(
  snapshot: TechnicalDraftSnapshot,
  readImage?: (assetId: string) => Uint8Array | null,
  mode: DraftExportMode = "draft",
  ruleTables: readonly RuleTable[] = [],
): Promise<Buffer> {
  const zip = new JSZip();
  const props = { date: new Date(Date.UTC(2000, 0, 1)), createFolders: false };
  // 快照锁定样式时按样式排版；没有样式的历史快照沿用内置版式。
  const style = snapshot.style?.config ?? null;
  const legacy = snapshot.styleLayout === undefined;
  const page = style ? stylePageTwips(style) : LEGACY_PAGE;
  // 目录页加入之前的快照没有 toc，重导时保持当时的渲染结果。
  const toc = snapshot.toc !== undefined;
  const anchors = toc ? draftTocAnchors(snapshot.chapters) : [];
  const embedded = new Map<string, EmbeddedImage>();
  let drawings = 0;
  let mediaBytes = 0;
  const resolveImage = readImage
    ? (assetId: string): SectionImage | null => {
        let entry = embedded.get(assetId);
        if (!entry) {
          const bytes = readImage(assetId);
          const info = bytes ? draftEmbeddableImage(bytes) : null;
          if (!bytes || !info) return null;
          // STORE 不压缩图片，超出导出上限时无需再读后续图片或组装整包。
          mediaBytes += bytes.byteLength;
          if (mediaBytes > MAX_DRAFT_BYTES)
            throw new Error("文档超过当前导出大小限制。");
          const part = imageParts[info.format];
          entry = {
            relationshipId: "rId" + (embedded.size + 2),
            part: `media/${assetId}.${part.extension}`,
            extension: part.extension,
            contentType: part.contentType,
            bytes,
            ...contain(info.width, info.height, page),
          };
          embedded.set(assetId, entry);
        }
        // 同一资源被多处引用时共用一个媒体部件，图形编号仍须逐处唯一。
        return {
          relationshipId: entry.relationshipId,
          drawingId: ++drawings,
          width: entry.width,
          height: entry.height,
        };
      }
    : undefined;
  const front = frontMatter(snapshot, anchors, mode);
  const content = chapterParagraphs(
    snapshot,
    resolveImage,
    page.textWidth,
    anchors,
    mode,
    ruleTables,
  );
  const images = [...embedded.values()];
  const imageTypes = [
    ...new Map(
      images.map((entry) => [entry.extension, entry.contentType]),
    ).entries(),
  ]
    .map(
      ([extension, contentType]) =>
        `<Default Extension="${extension}" ContentType="${contentType}"/>`,
    )
    .join("");
  const imageRelations = images
    .map(
      (entry) =>
        `<Relationship Id="${entry.relationshipId}" Type="${wordNamespaces.r}/image" Target="${entry.part}"/>`,
    )
    .join("");

  const header = style ? styleHeaderXml(style.header) : null;
  const footer = style
    ? styleFooterXml(style.footer, style.pageNumber, legacy)
    : null;
  // 前置页编号时与正文共用页脚；不编号时用不带页码域的页脚，只有页脚文字。
  const frontFooterXml =
    !toc || !style
      ? null
      : style.pageNumber.frontMatterNumbered
        ? footer
        : styleFooterXml(
            style.footer,
            { ...style.pageNumber, enabled: false },
            legacy,
          );
  // 内容与正文页脚相同时共用一个部件。
  const frontFooter =
    frontFooterXml && frontFooterXml !== footer
      ? { part: "footer2.xml", xml: frontFooterXml }
      : null;
  // 图片关系从 rId2 起连续占用，页眉页脚的关系编号接在其后。
  const headerId = header ? `rId${images.length + 2}` : undefined;
  const footerId = footer
    ? `rId${images.length + (header ? 3 : 2)}`
    : undefined;
  // 独立的前置页脚部件接在正文页脚之后；否则复用正文页脚，没有页脚就不引用。
  const frontFooterId = frontFooter
    ? `rId${images.length + (header ? 3 : 2) + (footer ? 1 : 0)}`
    : frontFooterXml
      ? footerId
      : undefined;
  const headerType = header
    ? `<Override PartName="/word/header1.xml" ContentType="${mimePrefix}header+xml"/>`
    : "";
  const footerType = footer
    ? `<Override PartName="/word/footer1.xml" ContentType="${mimePrefix}footer+xml"/>`
    : "";
  const frontFooterType = frontFooter
    ? `<Override PartName="/word/${frontFooter.part}" ContentType="${mimePrefix}footer+xml"/>`
    : "";
  const headerRelation = header
    ? `<Relationship Id="${headerId}" Type="${wordNamespaces.r}/header" Target="header1.xml"/>`
    : "";
  const footerRelation = footer
    ? `<Relationship Id="${footerId}" Type="${wordNamespaces.r}/footer" Target="footer1.xml"/>`
    : "";
  const frontFooterRelation = frontFooter
    ? `<Relationship Id="${frontFooterId}" Type="${wordNamespaces.r}/footer" Target="${frontFooter.part}"/>`
    : "";

  // 目录页另起一节：前置节收在分节段落里，正文节从下一页开始。
  const frontSection = !toc
    ? ""
    : style
      ? styleSectionProperties(
          style,
          { header: headerId, footer: frontFooterId },
          { frontMatter: true, legacy },
        )
      : legacySection(true);
  const body = toc
    ? `${front}<w:p><w:pPr>${frontSection}</w:pPr></w:p>${content}`
    : front + content;

  zip.file(
    "[Content_Types].xml",
    `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageTypes}<Override PartName="/word/document.xml" ContentType="${mimePrefix}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${mimePrefix}styles+xml"/>${headerType}${footerType}${frontFooterType}</Types>`,
    props,
  );
  zip.file(
    "_rels/.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/officeDocument" Target="word/document.xml"/></Relationships>`,
    props,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/styles" Target="styles.xml"/>${imageRelations}${headerRelation}${footerRelation}${frontFooterRelation}</Relationships>`,
    props,
  );
  const subheadingStyles = snapshot.chapters.some(
    ({ depth }) => (depth ?? 1) > 1,
  )
    ? [2, 3]
        .map(
          (depth) =>
            `<w:style w:type="paragraph" w:styleId="Heading${depth}"><w:name w:val="heading ${depth}"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="140" w:after="80"/><w:outlineLvl w:val="${depth - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${depth === 2 ? 27 : 24}"/></w:rPr></w:style>`,
        )
        .join("")
    : "";
  zip.file(
    "word/styles.xml",
    style
      ? styleStylesXml(style, auxiliaryStyles(style, toc), legacy)
      : `${xml}<w:styles xmlns:w="${wordNamespaces.w}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftNote"><w:name w:val="Draft Note"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="555555"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="FigureCaption"><w:name w:val="Figure Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="80" w:after="160"/><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="21"/></w:rPr></w:style>${subheadingStyles}${toc ? LEGACY_TOC_TITLE : ""}</w:styles>`,
    props,
  );
  for (const entry of images) {
    zip.file(`word/${entry.part}`, entry.bytes, props);
  }
  if (header) zip.file("word/header1.xml", header, props);
  if (footer) zip.file("word/footer1.xml", footer, props);
  if (frontFooter) zip.file(`word/${frontFooter.part}`, frontFooter.xml, props);
  const { w, r, wp, a, pic } = wordNamespaces;
  const document =
    `${xml}<w:document xmlns:w="${w}" xmlns:r="${r}" xmlns:wp="${wp}" xmlns:a="${a}" xmlns:pic="${pic}"><w:body>${body}` +
    `${style ? styleSectionProperties(style, { header: headerId, footer: footerId }, { legacy }) : legacySection(false)}</w:body></w:document>`;
  // 组装后复查书签与域的关联，有出入就不写出文件。
  if (toc) verifyDraftToc(document, anchors);
  zip.file("word/document.xml", document, props);
  return zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
}
