/**
 * 福建省 2022 年版房屋建筑施工招标「第八章 投标文件格式」空白底稿。
 * 只有 PDF、没有可切的 Word 格式章时，生成可扫描、可回填的 DOCX，不能代替电子标平台正式格式包。
 */
import JSZip from "jszip";
import {
  wordNamespaces,
  wordParagraph,
  wordRun,
} from "../export/draft-word-ml";

const TEXT_WIDTH = 9026;
const xmlDecl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relNs = "http://schemas.openxmlformats.org/package/2006/relationships";
const mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
const BLANK = "＿＿＿＿＿＿";

export const CONSTRUCTION_FORMAT_NOTICE =
  "招标原件是 PDF，已按福建省 2022 年版施工招标第八章生成可回填底稿。电子标平台下载的正式格式 DOCX 仍应优先导入。";

/** 合册时把技术标章节替换进这一段，而不是把第八章接到作文后面。 */
export const CONSTRUCTION_TECHNICAL_PLACEHOLDER =
  "本章由技术标正文合册并入，商务底稿不在此展开。";

function p(text: string, style: "Normal" | "Heading1" | "Heading2" = "Normal") {
  const align = style === "Heading1" ? '<w:jc w:val="center"/>' : "";
  return wordParagraph(wordRun(text), style).replace(
    "</w:pPr>",
    `${align}</w:pPr>`,
  );
}

function table(headers: string[], rows: string[][]) {
  const columns = headers.length;
  const width = Math.floor(TEXT_WIDTH / columns);
  const last = TEXT_WIDTH - width * (columns - 1);
  const widths = headers.map((_, i) => (i === columns - 1 ? last : width));
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((name) => `<w:${name} w:val="single" w:sz="4" w:color="666666"/>`)
    .join("");
  function rowXml(cells: string[], heading: boolean) {
    const tds = cells
      .map((cell, index) => {
        const color = heading ? '<w:shd w:fill="D9E2F3"/>' : "";
        return (
          `<w:tc><w:tcPr><w:tcW w:w="${widths[index]}" w:type="dxa"/>${color}</w:tcPr>` +
          wordParagraph(
            wordRun(cell, heading ? "<w:b/>" : ""),
            "Normal",
            false,
            "left",
          ) +
          "</w:tc>"
        );
      })
      .join("");
    return `<w:tr>${heading ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${tds}</w:tr>`;
  }
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid>${grid}</w:tblGrid>${rowXml(headers, true)}${rows.map((r) => rowXml(r, false)).join("")}</w:tbl>`
  );
}

function bodyXml() {
  return (
    p("第八章 投标文件格式", "Heading1") +
    p("招标编号：" + BLANK) +
    p("项目名称：" + BLANK) +
    p("招标人：" + BLANK) +
    p("投标人：" + BLANK) +
    p("一、投标函", "Heading1") +
    p("致：" + BLANK) +
    p(
      "1．我方已仔细研究了本施工标段施工招标文件的全部内容，愿意按合同约定实施和完成承包工程，修补工程中的任何缺陷。",
    ) +
    p("投标总价（大写）：" + BLANK) +
    p("投标总价（小写）：" + BLANK) +
    p("工期：" + BLANK) +
    p("项目负责人：" + BLANK) +
    p("一级建造师注册编号：" + BLANK) +
    p("投标保证金：" + BLANK) +
    p("投标人名称：" + BLANK) +
    p("投标人（盖单位公章）：") +
    p("二、投标函附录", "Heading1") +
    table(["计划工期", "缺陷责任期", "质量要求"], [["", "", ""]]) +
    p("三、法定代表人身份证明", "Heading1") +
    p("投标人名称：" + BLANK) +
    p("法定代表人：" + BLANK) +
    p("法定代表人身份证人像面（复印件）：") +
    p("法定代表人身份证国徽面（复印件）：") +
    p("法定代表人（签字）：") +
    p("四、授权委托书", "Heading1") +
    p("法定代表人：" + BLANK) +
    p("委托代理人：" + BLANK) +
    p(
      "代理人根据授权，以我方名义签署、澄清、说明、补正、递交、撤回、修改投标文件、签订合同和处理有关事宜，其法律后果由我方承担。",
    ) +
    p("法定代表人授权委托书（复印件）：") +
    p("授权代表身份证人像面（复印件）：") +
    p("授权代表身份证国徽面（复印件）：") +
    p("投标人（盖单位公章）：") +
    p("五、投标保证金", "Heading1") +
    p("投标保证金：" + BLANK) +
    p("附：投标保证金凭证（复印件）：") +
    p("六、已标价工程量清单", "Heading1") +
    p("投标总价（小写）：" + BLANK) +
    p("投标总价（大写）：" + BLANK) +
    table(
      ["序号", "汇总内容", "金额（元）"],
      [
        ["1", "分部分项工程", BLANK],
        ["2", "措施项目", BLANK],
        ["3", "其他项目", BLANK],
        ["4", "规费", BLANK],
        ["5", "税金", BLANK],
        ["", "合计", BLANK],
      ],
    ) +
    p("七、项目管理机构", "Heading1") +
    table(
      ["序号", "姓名", "职务", "职称", "专业", "执业资格", "承担工作"],
      [["…", "", "", "", "", "", ""]],
    ) +
    p("八、资格审查资料", "Heading1") +
    p("营业执照（复印件）：") +
    p("资质证书（复印件）：") +
    p("安全生产许可证（复印件）：") +
    p("财务审计报告（复印件）：") +
    p("纳税凭证（复印件）：") +
    p("社保缴纳凭证（复印件）：") +
    p("类似项目情况：" + BLANK) +
    p("九、施工组织设计", "Heading1") +
    p(CONSTRUCTION_TECHNICAL_PLACEHOLDER)
  );
}

/** 生成可被扫描字段、回填和合册使用的施工格式空白 DOCX。 */
export async function buildConstructionFormatDocx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `${xmlDecl}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="${mime}document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="${mime}styles+xml"/>
</Types>`,
  );
  zip.folder("_rels")?.file(
    ".rels",
    `${xmlDecl}<Relationships xmlns="${relNs}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.folder("word")?.file(
    "styles.xml",
    `${xmlDecl}<w:styles xmlns:w="${wordNamespaces.w}">
  <w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
</w:styles>`,
  );
  zip.folder("word")?.file(
    "document.xml",
    `${xmlDecl}<w:document xmlns:w="${wordNamespaces.w}">
  <w:body>${bodyXml()}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body>
</w:document>`,
  );
  zip.folder("word/_rels")?.file(
    "document.xml.rels",
    `${xmlDecl}<Relationships xmlns="${relNs}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}
