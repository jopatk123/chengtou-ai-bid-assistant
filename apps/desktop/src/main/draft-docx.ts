import {
  draftChapterPending,
  type TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import JSZip from "jszip";
import { draftParagraph as paragraph, wordNamespaces } from "./draft-word-ml";
import {
  sectionWordXml,
  type SectionImage,
} from "./infra/content/section-word-ml";
import { readImageInfo } from "./infra/files/image-info";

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

/** 草稿按 contain 等比缩放：不超过版心，也不放大到超过原始像素尺寸。 */
function contain(widthPx: number, heightPx: number) {
  const width = widthPx * EMU_PER_PIXEL;
  const height = heightPx * EMU_PER_PIXEL;
  const scale = Math.min(
    1,
    ((PAGE_WIDTH - 2 * PAGE_MARGIN) * EMU_PER_TWIP) / width,
    ((PAGE_HEIGHT - 2 * PAGE_MARGIN) * EMU_PER_TWIP) / height,
  );
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

export function technicalDraftParagraphs(
  snapshot: TechnicalDraftSnapshot,
  resolveImage?: (assetId: string) => SectionImage | null,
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
        blocks.push(sectionWordXml(chapter.contentHtml, resolveImage));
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
            ...contain(info.width, info.height),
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
  const body = technicalDraftParagraphs(snapshot, resolveImage);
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

  zip.file(
    "[Content_Types].xml",
    `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${imageTypes}<Override PartName="/word/document.xml" ContentType="${mimePrefix}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${mimePrefix}styles+xml"/></Types>`,
    props,
  );
  zip.file(
    "_rels/.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/officeDocument" Target="word/document.xml"/></Relationships>`,
    props,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/styles" Target="styles.xml"/>${imageRelations}</Relationships>`,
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
    `${xml}<w:styles xmlns:w="${wordNamespaces.w}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftNote"><w:name w:val="Draft Note"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="555555"/><w:sz w:val="20"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="FigureCaption"><w:name w:val="Figure Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="80" w:after="160"/><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="21"/></w:rPr></w:style>${subheadingStyles}</w:styles>`,
    props,
  );
  for (const entry of images) {
    zip.file(`word/${entry.part}`, entry.bytes, props);
  }
  const { w, r, wp, a, pic } = wordNamespaces;
  zip.file(
    "word/document.xml",
    `${xml}<w:document xmlns:w="${w}" xmlns:r="${r}" xmlns:wp="${wp}" xmlns:a="${a}" xmlns:pic="${pic}"><w:body>${body}<w:sectPr><w:pgSz w:w="${PAGE_WIDTH}" w:h="${PAGE_HEIGHT}"/><w:pgMar w:top="${PAGE_MARGIN}" w:right="${PAGE_MARGIN}" w:bottom="${PAGE_MARGIN}" w:left="${PAGE_MARGIN}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    props,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
}
