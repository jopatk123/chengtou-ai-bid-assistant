import {
  draftChapterPending,
  type TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import JSZip from "jszip";
import { draftParagraph as paragraph } from "./draft-word-ml";
import { sectionWordXml } from "./infra/content/section-word-ml";

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const wordNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const relationNs =
  "http://schemas.openxmlformats.org/package/2006/relationships";
const officeRelations =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const mimePrefix =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.";

export function technicalDraftParagraphs(
  snapshot: TechnicalDraftSnapshot,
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
        blocks.push(sectionWordXml(chapter.contentHtml));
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

export async function buildTechnicalDraftDocx(
  snapshot: TechnicalDraftSnapshot,
): Promise<Buffer> {
  const zip = new JSZip();
  const props = { date: new Date(Date.UTC(2000, 0, 1)), createFolders: false };
  zip.file(
    "[Content_Types].xml",
    `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${mimePrefix}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${mimePrefix}styles+xml"/></Types>`,
    props,
  );
  zip.file(
    "_rels/.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${officeRelations}/officeDocument" Target="word/document.xml"/></Relationships>`,
    props,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${officeRelations}/styles" Target="styles.xml"/></Relationships>`,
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
    `${xml}<w:styles xmlns:w="${wordNs}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftNote"><w:name w:val="Draft Note"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="555555"/><w:sz w:val="20"/></w:rPr></w:style>${subheadingStyles}</w:styles>`,
    props,
  );
  zip.file(
    "word/document.xml",
    `${xml}<w:document xmlns:w="${wordNs}"><w:body>${technicalDraftParagraphs(snapshot)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    props,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
}
