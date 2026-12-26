/**
 * 福建省 2022 年版房屋建筑施工招标「第八章 投标文件格式」空白底稿。
 * 只有 PDF、没有可切的 Word 格式章时，生成可扫描、可回填的 DOCX，不能代替电子标平台正式格式包。
 */
import JSZip from "jszip";
import {
  escapeWordText,
  wordBookmark,
  wordField,
  wordNamespaces,
  wordParagraph,
  wordRun,
} from "../export/draft-word-ml";

const TEXT_WIDTH = 9026;
const PAGE = { w: 11906, h: 16838, m: 1440 };
const xmlDecl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const relNs = "http://schemas.openxmlformats.org/package/2006/relationships";
const mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
const BLANK = "＿＿＿＿＿＿";

export const CONSTRUCTION_FORMAT_NOTICE =
  "招标原件是 PDF，已按福建省 2022 年版施工招标第八章生成可回填底稿。电子标平台下载的正式格式 DOCX 仍应优先导入。";

/** 合册时把技术标章节替换进这一段，而不是把第八章接到作文后面。 */
export const CONSTRUCTION_TECHNICAL_PLACEHOLDER =
  "本章由技术标正文合册并入，商务底稿不在此展开。";

const CHAPTERS = [
  { title: "一、投标函", bookmark: "Ch1_Letter" },
  { title: "二、投标函附录", bookmark: "Ch2_Appendix" },
  { title: "三、法定代表人身份证明", bookmark: "Ch3_Identity" },
  { title: "四、授权委托书", bookmark: "Ch4_Auth" },
  { title: "五、投标保证金", bookmark: "Ch5_Bond" },
  { title: "六、已标价工程量清单", bookmark: "Ch6_Boq" },
  { title: "七、项目管理机构", bookmark: "Ch7_Staff" },
  { title: "八、资格审查资料", bookmark: "Ch8_Qual" },
  { title: "九、施工组织设计", bookmark: "Ch9_Org" },
] as const;

type ParaStyle =
  | "Normal"
  | "Heading1"
  | "Heading2"
  | "Heading3"
  | "DraftTitle"
  | "TocTitle"
  | "DraftNote"
  | "FigureCaption";

function p(
  text: string,
  style: ParaStyle = "Normal",
  opts: { pageBreak?: boolean; keepNext?: boolean; center?: boolean } = {},
) {
  const center =
    opts.center ||
    style === "Heading1" ||
    style === "DraftTitle" ||
    style === "TocTitle";
  return wordParagraph(wordRun(text), style, opts.keepNext).replace(
    "</w:pPr>",
    `${opts.pageBreak ? "<w:pageBreakBefore/>" : ""}${center ? '<w:jc w:val="center"/>' : ""}</w:pPr>`,
  );
}

function heading1(title: string, bookmark: string, id: number) {
  return wordParagraph(
    wordBookmark(id, bookmark, wordRun(title)),
    "Heading1",
  ).replace("</w:pPr>", '<w:pageBreakBefore/><w:jc w:val="center"/></w:pPr>');
}

function tocLine(title: string, bookmark: string) {
  return (
    `<w:p><w:pPr><w:pStyle w:val="Normal"/><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="${TEXT_WIDTH}"/></w:tabs><w:ind w:firstLine="0"/></w:pPr>` +
    wordRun(title) +
    "<w:r><w:tab/></w:r>" +
    wordField(`PAGEREF ${bookmark}`, "·") +
    "</w:p>"
  );
}

export function constructionTableXml(
  headers: string[],
  rows: string[][],
  colWidths?: number[],
) {
  const columns = headers.length;
  const widths =
    colWidths?.length === columns ? colWidths : equalWidths(columns);
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((name) => `<w:${name} w:val="single" w:sz="8" w:color="000000"/>`)
    .join("");
  const cellMar =
    "<w:tblCellMar><w:top w:w='40' w:type='dxa'/><w:left w:w='80' w:type='dxa'/><w:bottom w:w='40' w:type='dxa'/><w:right w:w='80' w:type='dxa'/></w:tblCellMar>";
  function rowXml(cells: string[], heading: boolean) {
    const tds = cells
      .map((cell, index) => {
        return (
          `<w:tc><w:tcPr><w:tcW w:w="${widths[index]}" w:type="dxa"/>` +
          `<w:vAlign w:val="center"/>${heading ? "<w:shd w:fill='F2F2F2'/>" : ""}</w:tcPr>` +
          wordParagraph(
            wordRun(cell, heading ? "<w:b/>" : ""),
            "TableText",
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
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders>${cellMar}<w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid>${grid}</w:tblGrid>${rowXml(headers, true)}${rows.map((r) => rowXml(r, false)).join("")}</w:tbl>`
  );
}

function equalWidths(columns: number) {
  const width = Math.floor(TEXT_WIDTH / columns);
  const last = TEXT_WIDTH - width * (columns - 1);
  return Array.from({ length: columns }, (_, i) =>
    i === columns - 1 ? last : width,
  );
}

export function constructionTableRest(parts: number[]) {
  return [...parts, TEXT_WIDTH - parts.reduce((sum, n) => sum + n, 0)];
}

/** 证件槽：固定行高虚线框，回填时把图写入单元格而不是挤在题注旁。 */
export function constructionAttachmentSlot(height = 4800) {
  const borders = ["top", "left", "bottom", "right"]
    .map((name) => `<w:${name} w:val="dashed" w:sz="6" w:color="808080"/>`)
    .join("");
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/>` +
    `<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid><w:gridCol w:w="${TEXT_WIDTH}"/></w:tblGrid>` +
    `<w:tr><w:trPr><w:trHeight w:val="${height}" w:hRule="atLeast"/></w:trPr>` +
    `<w:tc><w:tcPr><w:tcW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>` +
    wordParagraph(wordRun(" "), "TableText").replace(
      "</w:pPr>",
      '<w:jc w:val="center"/></w:pPr>',
    ) +
    `</w:tc></w:tr></w:tbl>`
  );
}

function caption(text: string, height?: number) {
  return (
    wordParagraph(wordRun(text), "FigureCaption", true) +
    constructionAttachmentSlot(height)
  );
}

function section(index: number, inner: string) {
  const chapter = CHAPTERS[index];
  return heading1(chapter.title, chapter.bookmark, index + 1) + inner;
}

function cover() {
  return (
    p("投 标 文 件", "DraftTitle") +
    p("（施工）", "Normal", { center: true }) +
    p("招标编号：" + BLANK) +
    p("项目名称：" + BLANK) +
    p("招标人：" + BLANK) +
    p("投标人：" + BLANK) +
    p("工期：" + BLANK) +
    p("投标总价（小写）：" + BLANK) +
    p("投标总价（大写）：" + BLANK) +
    p("日期：" + BLANK) +
    p("第八章 投标文件格式", "Normal", { center: true })
  );
}

function toc() {
  return (
    p("目录", "TocTitle", { pageBreak: true, center: true }) +
    CHAPTERS.map((chapter) => tocLine(chapter.title, chapter.bookmark)).join("")
  );
}

function bodyXml() {
  return (
    cover() +
    toc() +
    section(
      0,
      p("致：" + BLANK) +
        p("项目名称：" + BLANK) +
        p(
          "1．我方已仔细研究了本项目施工招标文件的全部内容，愿意以如下投标总报价，按合同约定实施和完成承包工程，修补工程中的任何缺陷，工程质量达到招标文件规定的标准。",
        ) +
        p("投标总价（大写）：" + BLANK) +
        p("投标总价（小写）：" + BLANK) +
        p("工期：" + BLANK) +
        p("质量要求：" + BLANK) +
        p("2．我方承诺在投标有效期内不修改、撤销投标文件。") +
        p("3．随同本投标函提交投标保证金一份。") +
        p("投标保证金：" + BLANK) +
        p("4．如中标，我方承诺") +
        p("（1）将派出下列人员为本项目的项目负责人。") +
        p("项目负责人：" + BLANK) +
        p("一级建造师注册编号：" + BLANK) +
        p("（2）在收到中标通知书后，在中标通知书规定的期限内与你方签订合同。") +
        p("（3）随同本投标函递交的投标函附录属于合同文件的组成部分。") +
        p("（4）按照招标文件规定向你方递交履约担保。") +
        p("（5）在合同约定的期限内完成并移交全部合同工程。") +
        p("（6）按月足额支付工人工资。") +
        p(
          "（7）政府审计部门要求对我方收取的工程款资金流向进行延伸审计的，我方无条件接受延伸审计并主动配合。",
        ) +
        p(
          "5．我方已对所递交的投标文件及其有关资料（包括第三方提供的资料）的真实性进行了审查，保证其内容完整、真实和准确，若存在虚假，同意招标人或行政主管部门按照弄虚作假进行处理。同时，声明不存在招标文件第二章投标人须知规定的任何一种投标无效情形。",
        ) +
        p("6．其他补充说明：无。") +
        p("投标人名称：" + BLANK) +
        p("投标人（盖单位公章）：") +
        p("法定代表人或其委托代理人（签字）：") +
        p("地址：" + BLANK) +
        p("日期：" + BLANK),
    ) +
    section(
      1,
      constructionTableXml(
        ["序号", "项目内容", "合同条款号", "约定内容"],
        [
          ["1", "缺陷责任期", "15.2", ""],
          ["2", "计划工期", "1.1.4.3", ""],
          ["3", "质量要求", "5.1", ""],
          ["4", "承包人履约担保金额", "3.7", "为中标合同价的 10%"],
          [
            "5",
            "分包",
            "3.5.1",
            "除专用合同条款约定允许分包外，其余工程均不得分包。",
          ],
        ],
        constructionTableRest([700, 2400, 1600]),
      ),
    ) +
    section(
      2,
      p("投标人名称：" + BLANK) +
        p("单位性质：" + BLANK) +
        p("地址：" + BLANK) +
        p("法定代表人：" + BLANK) +
        p("性别：" + BLANK) +
        p("职务：" + BLANK) +
        p("系本单位的法定代表人。") +
        p("特此证明。") +
        caption("法定代表人身份证人像面（复印件）：", 3600) +
        caption("法定代表人身份证国徽面（复印件）：", 3600) +
        p("法定代表人（签字）：") +
        p("投标人（盖单位公章）：") +
        p("日期：" + BLANK),
    ) +
    section(
      3,
      p("法定代表人：" + BLANK) +
        p("委托代理人：" + BLANK) +
        p(
          "代理人根据授权，以我方名义签署、澄清、说明、补正、递交、撤回、修改投标文件、签订合同和处理有关事宜，其法律后果由我方承担。委托期限自本委托书签署之日起至投标有效期结束。代理人无转委托权。",
        ) +
        caption("法定代表人授权委托书（复印件）：", 4200) +
        caption("授权代表身份证人像面（复印件）：", 3600) +
        caption("授权代表身份证国徽面（复印件）：", 3600) +
        p("投标人（盖单位公章）：") +
        p("法定代表人（签字）：") +
        p("委托代理人（签字）：") +
        p("日期：" + BLANK),
    ) +
    section(
      4,
      p("投标保证金：" + BLANK) +
        p(
          "我方已按招标文件规定提交投标保证金。电汇备注注明招标编号。本页后附银行转账回单或保函复印件。",
        ) +
        caption("投标保证金凭证（复印件）：", 4200),
    ) +
    section(
      5,
      p("投标总价", "Heading2") +
        p("投标总价（小写）：" + BLANK) +
        p("投标总价（大写）：" + BLANK) +
        constructionTableXml(
          ["序号", "汇总内容", "金额（元）"],
          [
            ["1", "分部分项工程", BLANK],
            ["2", "措施项目", BLANK],
            ["3", "其他项目", BLANK],
            ["4", "规费", BLANK],
            ["5", "税金", BLANK],
            ["—", "合计", BLANK],
          ],
          constructionTableRest([900, 4513]),
        ) +
        p("分部分项工程量清单计价表", "Heading2") +
        p("项目名称：" + BLANK) +
        p("招标编号：" + BLANK) +
        constructionTableXml(
          [
            "序号",
            "项目编码",
            "项目名称",
            "计量单位",
            "工程量",
            "综合单价（元）",
            "合价（元）",
          ],
          [
            [
              "—",
              "—",
              "（明细见招标平台已标价工程量清单）",
              "—",
              "—",
              "—",
              "—",
            ],
          ],
          constructionTableRest([700, 1800, 2000, 800, 900, 1300]),
        ) +
        p("措施项目清单计价表", "Heading2") +
        constructionTableXml(
          ["序号", "项目名称", "金额（元）"],
          [["—", "（明细见已标价工程量清单）", "—"]],
          constructionTableRest([900, 4513]),
        ) +
        p("其他项目清单计价表", "Heading2") +
        constructionTableXml(
          ["序号", "项目名称", "金额（元）"],
          [["—", "（明细见已标价工程量清单）", "—"]],
          constructionTableRest([900, 4513]),
        ) +
        p("规费、税金项目清单计价表", "Heading2") +
        constructionTableXml(
          ["序号", "项目名称", "金额（元）"],
          [
            ["1", "规费", "—"],
            ["2", "税金", "—"],
            ["—", "合计", "—"],
          ],
          constructionTableRest([900, 4513]),
        ) +
        p(
          "注：已导入已标价清单时按分部分项、措施、其他项目回填明细；无明细时只回填合计，不把总价拆成套价。",
          "DraftNote",
        ),
    ) +
    section(
      6,
      constructionTableXml(
        ["序号", "姓名", "职务", "职称", "专业", "执业资格", "承担工作"],
        [["…", "", "", "", "", "", ""]],
        constructionTableRest([700, 1200, 1100, 1000, 1600, 2000]),
      ),
    ) +
    section(
      7,
      p("（一）投标人基本情况表", "Heading2") +
        constructionTableXml(
          ["项目", "内容"],
          [
            ["投标人名称", ""],
            ["法定代表人", ""],
            ["资质等级", ""],
            ["安全生产许可证", ""],
            ["注册地址", ""],
          ],
          constructionTableRest([2800]),
        ) +
        p("（二）近年完成的类似项目情况", "Heading2") +
        p("类似项目情况：" + BLANK) +
        p("（三）资格证照附件", "Heading2") +
        caption("营业执照（复印件）：", 6400) +
        caption("资质证书（复印件）：", 6400) +
        caption("安全生产许可证（复印件）：", 4800) +
        caption("财务审计报告（复印件）：", 4800) +
        caption("纳税凭证（复印件）：", 4200) +
        caption("社保缴纳凭证（复印件）：", 4200),
    ) +
    section(8, p(CONSTRUCTION_TECHNICAL_PLACEHOLDER))
  );
}

function stylesXml() {
  const w = wordNamespaces.w;
  const fonts =
    '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体" w:cs="Times New Roman"/>';
  return `${xmlDecl}<w:styles xmlns:w="${w}">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/><w:ind w:firstLine="0"/></w:pPr><w:rPr>${fonts}<w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="DraftTitle"><w:name w:val="Draft Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:before="600" w:after="200"/></w:pPr><w:rPr><w:b/><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="TocTitle"><w:name w:val="TOC Heading"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:before="240" w:after="200"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:spacing w:before="240" w:after="160"/><w:outlineLvl w:val="0"/><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/><w:spacing w:before="0" w:after="0" w:line="276" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="FigureCaption"><w:name w:val="Figure Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:ind w:firstLine="0"/><w:spacing w:before="160" w:after="40"/></w:pPr><w:rPr><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="DraftNote"><w:name w:val="Draft Note"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/><w:spacing w:before="80" w:after="80"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="595959"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:firstLine="0"/><w:jc w:val="center"/><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr></w:style>
</w:styles>`;
}

function headerLine(bidNo: string, project: string, bidder: string) {
  return `招标编号：${bidNo}    ${project}投标文件    投标人：${bidder}`;
}

function headerXml(values?: {
  bidNo?: string;
  project?: string;
  bidder?: string;
}) {
  return (
    `${xmlDecl}<w:hdr xmlns:w="${wordNamespaces.w}">` +
    `<w:p><w:pPr><w:pStyle w:val="Header"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="000000"/></w:pBdr><w:jc w:val="center"/></w:pPr>` +
    wordRun(
      headerLine(
        values?.bidNo?.trim() || BLANK,
        values?.project?.trim() || BLANK,
        values?.bidder?.trim() || BLANK,
      ),
    ) +
    `</w:p></w:hdr>`
  );
}

function emptyHeaderXml() {
  return `${xmlDecl}<w:hdr xmlns:w="${wordNamespaces.w}"><w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr></w:p></w:hdr>`;
}

function footerXml() {
  return (
    `${xmlDecl}<w:ftr xmlns:w="${wordNamespaces.w}">` +
    `<w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="center"/></w:pPr>` +
    wordRun("第 ") +
    wordField("PAGE", "1") +
    wordRun(" 页") +
    `</w:p></w:ftr>`
  );
}

function emptyFooterXml() {
  return `${xmlDecl}<w:ftr xmlns:w="${wordNamespaces.w}"><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr></w:p></w:ftr>`;
}

/** 把已回填的招标编号、项目名称、投标人写入页眉三个空位。 */
export function applyConstructionHeaderValues(
  headerXmlText: string,
  values: { bidNo?: string; project?: string; bidder?: string },
) {
  const filled = [
    escapeWordText(values.bidNo?.trim() || BLANK),
    escapeWordText(values.project?.trim() || BLANK),
    escapeWordText(values.bidder?.trim() || BLANK),
  ];
  let index = 0;
  return headerXmlText.replaceAll(BLANK, () => filled[index++] ?? BLANK);
}

/** 生成可被扫描字段、回填和合册使用的施工格式空白 DOCX。 */
export async function buildConstructionFormatDocx(): Promise<Buffer> {
  const zip = new JSZip();
  const { w, r } = wordNamespaces;
  zip.file(
    "[Content_Types].xml",
    `${xmlDecl}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="${mime}document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="${mime}styles+xml"/>
  <Override PartName="/word/header1.xml" ContentType="${mime}header+xml"/>
  <Override PartName="/word/headerFirst.xml" ContentType="${mime}header+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="${mime}footer+xml"/>
  <Override PartName="/word/footerFirst.xml" ContentType="${mime}footer+xml"/>
</Types>`,
  );
  zip.folder("_rels")?.file(
    ".rels",
    `${xmlDecl}<Relationships xmlns="${relNs}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.folder("word")?.file("styles.xml", stylesXml());
  zip.folder("word")?.file("header1.xml", headerXml());
  zip.folder("word")?.file("headerFirst.xml", emptyHeaderXml());
  zip.folder("word")?.file("footer1.xml", footerXml());
  zip.folder("word")?.file("footerFirst.xml", emptyFooterXml());
  zip.folder("word")?.file(
    "document.xml",
    `${xmlDecl}<w:document xmlns:w="${w}" xmlns:r="${r}">
  <w:body>${bodyXml()}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/><w:headerReference w:type="first" r:id="rId4"/><w:footerReference w:type="first" r:id="rId5"/><w:pgSz w:w="${PAGE.w}" w:h="${PAGE.h}"/><w:pgMar w:top="${PAGE.m}" w:right="${PAGE.m}" w:bottom="${PAGE.m}" w:left="${PAGE.m}" w:header="720" w:footer="720"/><w:pgNumType w:fmt="decimal" w:start="1"/><w:titlePg/></w:sectPr></w:body>
</w:document>`,
  );
  zip.folder("word/_rels")?.file(
    "document.xml.rels",
    `${xmlDecl}<Relationships xmlns="${relNs}">
  <Relationship Id="rId1" Type="${r}/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="${r}/header" Target="header1.xml"/>
  <Relationship Id="rId3" Type="${r}/footer" Target="footer1.xml"/>
  <Relationship Id="rId4" Type="${r}/header" Target="headerFirst.xml"/>
  <Relationship Id="rId5" Type="${r}/footer" Target="footerFirst.xml"/>
</Relationships>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}
