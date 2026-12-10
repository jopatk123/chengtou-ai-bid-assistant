import type { TechnicalDraftSnapshot } from "@chengtou/contracts";
import JSZip from "jszip";

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const wordNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const relationNs =
  "http://schemas.openxmlformats.org/package/2006/relationships";
const officeRelations =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const mimePrefix =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.";

function escapeXml(value: string) {
  for (const char of value) {
    const n = char.codePointAt(0)!;
    if (!(
      n === 9 ||
      n === 10 ||
      n === 13 ||
      (n >= 32 && n <= 0xd7ff) ||
      (n >= 0xe000 && n <= 0xfffd) ||
      (n >= 0x10000 && n <= 0x10ffff)
    ))
      throw new Error(
        "草稿中包含无法写入 Word 的字符，请核对项目名、章节或正文。",
      );
  }
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

type Style = "DraftTitle" | "Heading1" | "Normal" | "DraftNote";

function paragraph(value: string, style: Style = "Normal") {
  const runs = escapeXml(value)
    .split(/\r\n|\r|\n/)
    .map((line) => `<w:t xml:space="preserve">${line}</w:t>`)
    .join("<w:br/>");
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r>${runs}</w:r></w:p>`;
}

export function technicalDraftParagraphs(
  snapshot: TechnicalDraftSnapshot,
): string {
  if (snapshot.format !== "technical-draft-v1")
    throw new Error("不支持的技术草稿快照格式。");
  const missing = snapshot.chapters.filter(
    ({ status }) => status !== "ready",
  ).length;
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
    blocks.push(paragraph(`${index + 1}. ${chapter.title}`, "Heading1"));
    if (chapter.status === "ready") {
      for (const text of chapter.paragraphs) blocks.push(paragraph(text));
      blocks.push(paragraph(`依据：${chapter.source.label}`, "DraftNote"));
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
  zip.file(
    "word/styles.xml",
    `${xml}<w:styles xmlns:w="${wordNs}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="DraftNote"><w:name w:val="Draft Note"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="555555"/><w:sz w:val="20"/></w:rPr></w:style></w:styles>`,
    props,
  );
  zip.file(
    "word/document.xml",
    `${xml}<w:document xmlns:w="${wordNs}"><w:body>${technicalDraftParagraphs(snapshot)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    props,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
}
