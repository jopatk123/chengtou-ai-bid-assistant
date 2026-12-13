import { writeFileSync } from "node:fs";
import JSZip from "jszip";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

function paragraph(text: string, heading = false): string {
  const style = heading ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : "";
  return `<w:p>${style}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

/** 额外造一章带空字段行的底稿内容，供按章分页的审核用例使用。 */
export interface DraftChapter {
  heading: string;
  labels: string[];
}

export interface DraftOptions {
  /** 额外章节，供按章分页审核用例使用。 */
  extraChapters?: DraftChapter[];
  /**
   * 为法定代表人身份证明表追加空数据行，供表格单元格回填用例扫描出字段。
   * 默认只有表头，避免其它用例多出「姓名 / 职务」字段。
   */
  tableDataRows?: number;
}

/** 造一份含标题、空字段行和表格的商务底稿。 */
export async function writeTemplateDraft(
  path: string,
  labels: string[] = ["项目名称"],
  extraChapters: DraftChapter[] | DraftOptions = [],
): Promise<void> {
  const options: DraftOptions = Array.isArray(extraChapters)
    ? { extraChapters }
    : extraChapters;
  const chapters = options.extraChapters ?? [];
  const dataRows = Math.max(0, options.tableDataRows ?? 0);
  const tableRows = [
    `<w:tr><w:tc>${paragraph("姓名")}</w:tc><w:tc>${paragraph("职务")}</w:tc></w:tr>`,
    ...Array.from(
      { length: dataRows },
      () =>
        `<w:tr><w:tc>${paragraph("")}</w:tc><w:tc>${paragraph("")}</w:tc></w:tr>`,
    ),
  ].join("\n");
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  );
  zip.file(
    "word/styles.xml",
    `<w:styles xmlns:w="${W}">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/></w:style>
</w:styles>`,
  );
  zip.file(
    "word/document.xml",
    `<w:document xmlns:w="${W}"><w:body>
${paragraph("投标文件")}
${labels.map((label) => paragraph(`${label}：`)).join("\n")}
${paragraph("投标函", true)}
${paragraph("致：采购人")}
${paragraph("法定代表人身份证明", true)}
<w:tbl>
${tableRows}
</w:tbl>
${chapters
  .map(
    (chapter) =>
      `${paragraph(chapter.heading, true)}\n${chapter.labels
        .map((label) => paragraph(`${label}：`))
        .join("\n")}`,
  )
  .join("\n")}
</w:body></w:document>`,
  );
  writeFileSync(path, await zip.generateAsync({ type: "nodebuffer" }));
}
