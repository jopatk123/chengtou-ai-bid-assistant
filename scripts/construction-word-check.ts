/**
 * 生成一份施工套打核对底稿：保留技术表、写入已标价明细。
 * 产物在 test-results/construction-word-check.docx，不能当正式递交件。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import JSZip from "jszip";
import { mergeTechnicalAndBusinessDocx } from "../apps/desktop/src/main/modules/business/full-book-merge";
import {
  constructionBoqLines,
  replaceConstructionBoqTables,
} from "../apps/desktop/src/main/modules/business/construction-boq";
import {
  applyConstructionHeaderValues,
  buildConstructionFormatDocx,
} from "../apps/desktop/src/main/modules/template/construction-format-docx";
import {
  wordParagraph,
  wordRun,
} from "../apps/desktop/src/main/modules/export/draft-word-ml";

function heading(text: string) {
  return `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${wordRun(text)}</w:p>`;
}

async function technicalDocx() {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.folder("_rels")?.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.folder("word")?.file(
    "document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${heading("1. 进度计划")}${wordParagraph(wordRun("基坑土方按 768 日历天编排。"))}<w:tbl><w:tr><w:tc><w:p>${wordRun("作业人数")}</w:p></w:tc><w:tc><w:p>${wordRun("12")}</w:p></w:tc></w:tr></w:tbl><w:sectPr/></w:body>
</w:document>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

const lines = constructionBoqLines([
  {
    name: "挖一般土方",
    spec: "010101001001 三类土",
    unit: "m3",
    quantity: "100",
    unitPrice: "50",
    amountFen: 500000,
  },
  {
    name: "安全文明施工费",
    quantity: "1",
    unitPrice: "2000",
    amountFen: 200000,
  },
  {
    name: "社会保险费",
    quantity: "1",
    unitPrice: "300",
    amountFen: 30000,
  },
  {
    name: "增值税",
    quantity: "1",
    unitPrice: "700",
    amountFen: 70000,
  },
  {
    name: "模板工程",
    spec: "010402001001",
    unit: "m2",
    quantity: "20",
    unitPrice: "",
    amountFen: 400000,
  },
]);

const blank = await buildConstructionFormatDocx();
const zip = await JSZip.loadAsync(blank);
const original = await zip.file("word/document.xml")!.async("string");
zip.file(
  "word/document.xml",
  replaceConstructionBoqTables(original, lines).replaceAll(
    "＿＿＿＿＿＿",
    (value, offset, source: string) => {
      if (source.slice(Math.max(0, offset - 12), offset).includes("日期"))
        return "2026年3月1日";
      return value;
    },
  ),
);
const headerFile = zip.file("word/header1.xml");
if (headerFile) {
  zip.file(
    "word/header1.xml",
    applyConstructionHeaderValues(await headerFile.async("string"), {
      bidNo: "晋建施招20260922030",
      project: "五里高新园商办综合体",
      bidder: "闽南宏屹建设集团有限公司 & Co.",
    }),
  );
}
const business = Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
const merged = await mergeTechnicalAndBusinessDocx(
  await technicalDocx(),
  business,
  false,
  false,
  "construction",
);
const outDir = resolve("test-results");
mkdirSync(outDir, { recursive: true });
const out = join(outDir, "construction-word-check.docx");
writeFileSync(out, merged);
process.stdout.write(out + "\n");
