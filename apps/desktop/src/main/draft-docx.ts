import {
  draftChapterPending,
  type StyleTemplateConfig,
  type TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import JSZip from "jszip";
import { draftParagraph as paragraph, wordNamespaces } from "./draft-word-ml";
import {
  sectionWordXml,
  type SectionImage,
} from "./infra/content/section-word-ml";
import { readImageInfo } from "./infra/files/image-info";
import {
  styleFooterXml,
  styleHeaderXml,
  stylePageTwips,
  styleSectionProperties,
  styleStylesXml,
  type StylePageTwips,
} from "./style-word-ml";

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

const LEGACY_SECTION =
  `<w:sectPr><w:pgSz w:w="${PAGE_WIDTH}" w:h="${PAGE_HEIGHT}"/>` +
  `<w:pgMar w:top="${PAGE_MARGIN}" w:right="${PAGE_MARGIN}" w:bottom="${PAGE_MARGIN}" w:left="${PAGE_MARGIN}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;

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
 */
function auxiliaryStyles(config: StyleTemplateConfig): string {
  const size = (points: number) => Math.round(points * 2);
  const reset = '<w:ind w:firstLineChars="0" w:firstLine="0"/>';
  const title = size(config.body.sizePt + 6);
  const note = size(config.body.sizePt - 2);
  const caption = size(config.body.sizePt - 1.5);
  return (
    '<w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/>' +
    `<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/>${reset}<w:jc w:val="center"/></w:pPr>` +
    `<w:rPr><w:b/><w:sz w:val="${title}"/><w:szCs w:val="${title}"/></w:rPr></w:style>` +
    '<w:style w:type="paragraph" w:styleId="DraftNote"><w:name w:val="Draft Note"/><w:basedOn w:val="Normal"/>' +
    `<w:rPr><w:i/><w:color w:val="555555"/><w:sz w:val="${note}"/><w:szCs w:val="${note}"/></w:rPr></w:style>` +
    '<w:style w:type="paragraph" w:styleId="FigureCaption"><w:name w:val="Figure Caption"/><w:basedOn w:val="Normal"/>' +
    `<w:pPr><w:keepNext/><w:spacing w:before="80" w:after="160"/>${reset}<w:jc w:val="center"/></w:pPr>` +
    `<w:rPr><w:sz w:val="${caption}"/><w:szCs w:val="${caption}"/></w:rPr></w:style>`
  );
}

export function technicalDraftParagraphs(
  snapshot: TechnicalDraftSnapshot,
  resolveImage?: (assetId: string) => SectionImage | null,
  textWidth: number = LEGACY_PAGE.textWidth,
): string {
  if (snapshot.format !== "technical-draft-v1")
    throw new Error("不支持的技术草稿快照格式。");
  const missing = snapshot.chapters.filter(draftChapterPending).length;
  const blocks = [
    paragraph("技术标草稿", "DraftTitle"),
    paragraph(snapshot.projectName),
    paragraph(
      `投标范围 V${snapshot.scopeVersion}。内部核对用，不可作为定稿。`,
      "DraftNote",
    ),
    paragraph(
      `待补齐或复核章节：${missing}。本文未生成目录页码，排版与分页须在目标办公软件核对。`,
      "DraftNote",
    ),
  ];
  snapshot.chapters.forEach((chapter, index) => {
    const style =
      chapter.depth === 3
        ? "Heading3"
        : chapter.depth === 2
          ? "Heading2"
          : "Heading1";
    blocks.push(
      paragraph(`${chapter.number ?? index + 1}. ${chapter.title}`, style),
    );
    if (chapter.status === "container") return;
    if (chapter.status === "ready") {
      if (chapter.contentHtml !== undefined) {
        blocks.push(
          sectionWordXml(chapter.contentHtml, resolveImage, textWidth),
        );
      } else {
        for (const text of chapter.paragraphs) blocks.push(paragraph(text));
      }
      const label = chapter.bodyVersionId ? "原草稿依据" : "依据";
      const sources = chapter.sourceLabels?.join("、") || chapter.source.label;
      blocks.push(paragraph(`${label}：${sources}`, "DraftNote"));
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
  });
  return blocks.join("");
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
): Promise<Buffer> {
  const zip = new JSZip();
  const props = { date: new Date(Date.UTC(2000, 0, 1)), createFolders: false };
  // 快照锁定样式时按样式排版；没有样式的历史快照沿用内置版式。
  const style = snapshot.style?.config ?? null;
  const page = style ? stylePageTwips(style) : LEGACY_PAGE;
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
            throw new Error("草稿超过当前导出大小限制。");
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
  const body = technicalDraftParagraphs(snapshot, resolveImage, page.textWidth);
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
  const footer = style ? styleFooterXml(style.footer, style.pageNumber) : null;
  // 图片关系从 rId2 起连续占用，页眉页脚的关系编号接在其后。
  const headerId = header ? `rId${images.length + 2}` : undefined;
  const footerId = footer
    ? `rId${images.length + (header ? 3 : 2)}`
    : undefined;
  const headerType = header
    ? `<Override PartName="/word/header1.xml" ContentType="${mimePrefix}header+xml"/>`
    : "";
  const footerType = footer
    ? `<Override PartName="/word/footer1.xml" ContentType="${mimePrefix}footer+xml"/>`
    : "";
  const headerRelation = header
    ? `<Relationship Id="${headerId}" Type="${wordNamespaces.r}/header" Target="header1.xml"/>`
    : "";
  const footerRelation = footer
    ? `<Relationship Id="${footerId}" Type="${wordNamespaces.r}/footer" Target="footer1.xml"/>`
    : "";

  zip.file(
    "[Content_Types].xml",
    `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageTypes}<Override PartName="/word/document.xml" ContentType="${mimePrefix}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${mimePrefix}styles+xml"/>${headerType}${footerType}</Types>`,
    props,
  );
  zip.file(
    "_rels/.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/officeDocument" Target="word/document.xml"/></Relationships>`,
    props,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/styles" Target="styles.xml"/>${imageRelations}${headerRelation}${footerRelation}</Relationships>`,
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
      ? styleStylesXml(style, auxiliaryStyles(style))
      : `${xml}<w:styles xmlns:w="${wordNamespaces.w}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftNote"><w:name w:val="Draft Note"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="555555"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="FigureCaption"><w:name w:val="Figure Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="80" w:after="160"/><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="21"/></w:rPr></w:style>${subheadingStyles}</w:styles>`,
    props,
  );
  for (const entry of images) {
    zip.file(`word/${entry.part}`, entry.bytes, props);
  }
  if (header) zip.file("word/header1.xml", header, props);
  if (footer) zip.file("word/footer1.xml", footer, props);
  const { w, r, wp, a, pic } = wordNamespaces;
  zip.file(
    "word/document.xml",
    `${xml}<w:document xmlns:w="${w}" xmlns:r="${r}" xmlns:wp="${wp}" xmlns:a="${a}" xmlns:pic="${pic}"><w:body>${body}` +
      `${style ? styleSectionProperties(style, { header: headerId, footer: footerId }) : LEGACY_SECTION}</w:body></w:document>`,
    props,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
}
