import type { StyleTemplateConfig } from "@chengtou/contracts";
import { tableColumnWidths } from "../../infra/content/table-column-widths";
import JSZip from "jszip";
import {
  wordNamespaces,
  wordParagraph,
  wordRun,
} from "../export/draft-word-ml";
import {
  styleFooterXml,
  styleHeaderXml,
  stylePageTwips,
  styleSectionProperties,
  styleStylesXml,
} from "./style-word-ml";

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relationNs =
  "http://schemas.openxmlformats.org/package/2006/relationships";
const mimePrefix =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.";

const SAMPLE_TABLE = [
  ["序号", "项目", "说明"],
  ["1", "服务方案", "按章节顺序编写"],
  ["2", "质量保证", "对应评分项逐条响应"],
];

/** 使用与新草稿相同的列宽算法。 */
function sampleTable(textWidth: number): string {
  const widths = tableColumnWidths(
    SAMPLE_TABLE[0].map((_, column) => SAMPLE_TABLE.map((row) => row[column])),
    textWidth,
  );
  const grid = widths.map((width) => `<w:gridCol w:w="${width}"/>`).join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((name) => `<w:${name} w:val="single" w:sz="4" w:color="AAB5C1"/>`)
    .join("");
  const rows = SAMPLE_TABLE.map((cells, index) => {
    const heading = index === 0;
    const properties = heading ? "<w:trPr><w:tblHeader/></w:trPr>" : "";
    const columns = cells
      .map(
        (text, column) =>
          `<w:tc><w:tcPr><w:tcW w:w="${widths[column]}" w:type="dxa"/>${heading ? '<w:shd w:fill="EEF2F6"/>' : ""}</w:tcPr>` +
          `${wordParagraph(wordRun(text, heading ? "<w:b/>" : ""), "TableText")}</w:tc>`,
      )
      .join("");
    return `<w:tr>${properties}${columns}</w:tr>`;
  }).join("");
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${textWidth}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`
  );
}

/**
 * 用同一套样式部件生成样式预览：三级标题、正文段落和一张表格。
 * 内容是固定的示例文字，不含项目数据；同一配置生成的字节完全相同。
 */
export async function buildStylePreviewDocx(
  config: StyleTemplateConfig,
): Promise<Buffer> {
  const zip = new JSZip();
  const props = { date: new Date(Date.UTC(2000, 0, 1)), createFolders: false };
  const header = styleHeaderXml(config.header);
  const footer = styleFooterXml(config.footer, config.pageNumber);
  const headerReference = header ? "rId2" : undefined;
  const footerReference = footer ? (header ? "rId3" : "rId2") : undefined;

  const body = [
    wordParagraph(wordRun("一级标题样式示例"), "Heading1"),
    wordParagraph(
      wordRun(
        "正文段落示例：本段用于观察正文字体、字号、行距、首行缩进和两端对齐的实际效果，文字中混排 English words 与数字 12345。",
      ),
    ),
    wordParagraph(wordRun("二级标题样式示例"), "Heading2"),
    wordParagraph(
      wordRun("正文段落示例：换一段文字，观察段前段后间距与分页时的表现。"),
    ),
    wordParagraph(wordRun("三级标题样式示例"), "Heading3"),
    wordParagraph(wordRun("正文段落示例：表格宽度跟随版心，列宽按内容分配。")),
    sampleTable(stylePageTwips(config).textWidth),
  ].join("");

  zip.file(
    "[Content_Types].xml",
    `${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      `<Override PartName="/word/document.xml" ContentType="${mimePrefix}document.main+xml"/>` +
      `<Override PartName="/word/styles.xml" ContentType="${mimePrefix}styles+xml"/>` +
      (header
        ? `<Override PartName="/word/header1.xml" ContentType="${mimePrefix}header+xml"/>`
        : "") +
      (footer
        ? `<Override PartName="/word/footer1.xml" ContentType="${mimePrefix}footer+xml"/>`
        : "") +
      "</Types>",
    props,
  );
  zip.file(
    "_rels/.rels",
    `${xml}<Relationships xmlns="${relationNs}"><Relationship Id="rId1" Type="${wordNamespaces.r}/officeDocument" Target="word/document.xml"/></Relationships>`,
    props,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `${xml}<Relationships xmlns="${relationNs}">` +
      `<Relationship Id="rId1" Type="${wordNamespaces.r}/styles" Target="styles.xml"/>` +
      (header
        ? `<Relationship Id="${headerReference}" Type="${wordNamespaces.r}/header" Target="header1.xml"/>`
        : "") +
      (footer
        ? `<Relationship Id="${footerReference}" Type="${wordNamespaces.r}/footer" Target="footer1.xml"/>`
        : "") +
      "</Relationships>",
    props,
  );
  zip.file("word/styles.xml", styleStylesXml(config), props);
  if (header) zip.file("word/header1.xml", header, props);
  if (footer) zip.file("word/footer1.xml", footer, props);
  const { w, r } = wordNamespaces;
  zip.file(
    "word/document.xml",
    `${xml}<w:document xmlns:w="${w}" xmlns:r="${r}"><w:body>${body}` +
      `${styleSectionProperties(config, { header: headerReference, footer: footerReference })}` +
      "</w:body></w:document>",
    props,
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "STORE" });
}
