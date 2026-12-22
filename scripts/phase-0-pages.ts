import { mkdir, writeFile } from "node:fs/promises";
import JSZip from "jszip";
import { buildTechnicalDraftDocx } from "../apps/desktop/src/main/modules/export/draft-docx";
import {
  wordParagraph,
  wordRun,
} from "../apps/desktop/src/main/modules/export/draft-word-ml";
import { sectionWordXml } from "../apps/desktop/src/main/infra/content/section-word-ml";

const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const wordNs = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const officeRelations =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const props = { date: new Date(Date.UTC(2000, 0, 1)), createFolders: false };
const pageSetup =
  '<w:pgSz w:w="11906" w:h="16838"/>' +
  '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>';

function field(code: string, cached: string) {
  return (
    '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    wordRun(cached) +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  );
}

function bookmarked(text: string, id: number, name: string) {
  return (
    `<w:bookmarkStart w:id="${id}" w:name="${name}"/>` +
    wordRun(text) +
    `<w:bookmarkEnd w:id="${id}"/>`
  );
}

function heading(text: string, id: number, name: string, nextPage = false) {
  return (
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/>' +
    (nextPage ? "<w:pageBreakBefore/>" : "") +
    "</w:pPr>" +
    bookmarked(text, id, name) +
    "</w:p>"
  );
}

function pageRef(name: string) {
  return field("PAGEREF " + name, "未更新");
}

const rows = Array.from({ length: 58 }, (_, i) => {
  const check = i === 57 ? "巡检表范围终点" : "核对记录完整性";
  return `<tr><td>巡检点 ${i + 1}</td><td>${check}</td></tr>`;
}).join("");
const table = sectionWordXml(
  '<!-- yibiao:block -->\n<table id="inspection-table" data-yb-preset="headerRow">' +
    '<caption>跨页巡检记录表</caption><thead><tr><th scope="col">巡检点位</th>' +
    '<th scope="col">核对事项</th></tr></thead><tbody>' +
    rows +
    "</tbody></table>",
).replace(
  wordRun("巡检表范围终点"),
  bookmarked("巡检表范围终点", 4, "tableEnd"),
);

function documentBody(revised: boolean) {
  const front = [
    wordParagraph(wordRun("目录与页码验证样稿"), "DraftTitle"),
    wordParagraph(field('TOC \\o "1-1" \\h \\z \\u', "未更新目录")),
    wordParagraph(
      wordRun("现场巡检见第 ") + pageRef("inspection") + wordRun(" 页"),
    ),
    wordParagraph(
      wordRun("表格范围见第 ") +
        pageRef("tableStart") +
        wordRun("–") +
        pageRef("tableEnd") +
        wordRun(" 页"),
    ),
    `<w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/>${pageSetup}</w:sectPr></w:pPr></w:p>`,
  ];
  const intro =
    heading("第一章 项目说明", 1, "overview") +
    wordParagraph(wordRun("正文从这一页开始编号。请用页脚编号核对目录。"));
  const extra = revised
    ? Array.from({ length: 45 }, (_, index) =>
        wordParagraph(
          wordRun(`增补 ${index + 1}。本段用于重导后触发分页变化。`),
        ),
      ).join("")
    : "";
  const inspection =
    heading("第二章 现场巡检", 2, "inspection", true) +
    wordParagraph(
      bookmarked("巡检表范围起点", 3, "tableStart"),
      "Normal",
      true,
    ) +
    table;
  const final =
    heading("第三章 履约复核", 5, "review", true) +
    wordParagraph(wordRun("完成记录和处置安排的技术复核。"));
  return (
    front.join("") +
    intro +
    extra +
    inspection +
    final +
    `<w:sectPr><w:footerReference w:type="default" r:id="rId2"/>${pageSetup}<w:pgNumType w:start="1"/></w:sectPr>`
  );
}

const stem = "test-results/phase-0";
await mkdir(stem, { recursive: true });
const base = await buildTechnicalDraftDocx({
  format: "technical-draft-v1",
  projectName: "阶段 0 页码样稿",
  scopeVersion: 1,
  outlineConfirmationId: "synthetic-outline",
  factConfirmationId: "synthetic-fact",
  chapters: [],
});

for (const revised of [false, true]) {
  const zip = await JSZip.loadAsync(base);
  zip.file(
    "word/document.xml",
    `${xmlHeader}<w:document xmlns:w="${wordNs}" xmlns:r="${officeRelations}"><w:body>${documentBody(revised)}</w:body></w:document>`,
    props,
  );
  zip.file(
    "word/footer1.xml",
    `${xmlHeader}<w:ftr xmlns:w="${wordNs}">` +
      '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' +
      wordRun("正文第 ") +
      field("PAGE", "1") +
      wordRun(" 页") +
      "</w:p></w:ftr>",
    props,
  );
  const relsName = "word/_rels/document.xml.rels";
  const rels = await zip.file(relsName)!.async("string");
  zip.file(
    relsName,
    rels.replace(
      "</Relationships>",
      `<Relationship Id="rId2" Type="${officeRelations}/footer" Target="footer1.xml"/></Relationships>`,
    ),
    props,
  );
  const typesName = "[Content_Types].xml";
  const types = await zip.file(typesName)!.async("string");
  zip.file(
    typesName,
    types.replace(
      "</Types>",
      '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>',
    ),
    props,
  );
  const file = `${stem}/v0-1-${revised ? "revised" : "original"}.docx`;
  await writeFile(
    file,
    await zip.generateAsync({ type: "nodebuffer", compression: "STORE" }),
  );
  process.stdout.write(file + "\n");
}
