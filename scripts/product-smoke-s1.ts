/**
 * 本地成品冒烟：S1 抽章 → 文本/表格/附件回填 → 合册。
 * 产物写到 test-results/product-smoke/，不入仓。
 */
import assert from "node:assert/strict";
import { chaptersFromBlocks } from "../apps/desktop/src/main/modules/template/template-chapters";
import { scanTemplateFields } from "../apps/desktop/src/main/modules/template/template-scan";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import JSZip from "jszip";
import {
  extractBlocks,
  extractTemplateBlocks,
} from "../apps/desktop/src/main/infra/content/docx-blocks";
import {
  findBidFormatRange,
  sliceDocxByBlocks,
} from "../apps/desktop/src/main/modules/template/template-docx-slice";
import { renderBusinessDraft } from "../apps/desktop/src/main/modules/business/business-fill-docx";
import { mergeTechnicalAndBusinessDocx } from "../apps/desktop/src/main/modules/business/full-book-merge";

async function minimalTech(): Promise<Buffer> {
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
  <w:body>
    <w:p><w:r><w:t>技术标草稿（冒烟）</w:t></w:r></w:p>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
  </w:body>
</w:document>`,
  );
  zip.folder("word/_rels")?.file(
    "document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

async function syntheticBlank(): Promise<Buffer> {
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
  <w:body>
    <w:p><w:r><w:t>投标人名称：</w:t></w:r></w:p>
    <w:p><w:r><w:t>营业执照复印件：</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>姓名</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>职务</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>＿＿</w:t></w:r></w:p></w:tc>
        <w:tc><w:p></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:sectPr/>
  </w:body>
</w:document>`,
  );
  zip.folder("word/_rels")?.file(
    "document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

async function main() {
  const sample = resolve(
    "测试项目/10.10【定稿】福州海关缉私局海水上新型洞察感知技术服务项目招标文件-金丰.docx",
  );
  const png = resolve("resources/brand/logo-mark.png");
  if (!existsSync(sample)) {
    process.stdout.write("缺少福州海关样本，跳过 product-smoke-s1。\n");
    return;
  }

  const bytes = readFileSync(sample);
  const blocks = await extractBlocks(bytes);
  const range = findBidFormatRange(blocks);
  if (!range) throw new Error("未定位到投标文件格式章");

  const draft = await sliceDocxByBlocks(
    bytes,
    range.startBlock,
    range.endBlock,
  );
  const outDir = resolve("test-results/product-smoke");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "s1-format-draft.docx"), draft);

  // 用真实抽章结果走完扫描、回填和合册，合成底稿另测确定的图片与表格坐标。
  const sourceBlocks = await extractTemplateBlocks(draft);
  assert.equal(sourceBlocks.length, range.endBlock - range.startBlock);
  const chapters = chaptersFromBlocks(sourceBlocks, range.title).map(
    (chapter, i) => ({ ...chapter, id: String(i) }),
  );
  const candidates = scanTemplateFields(sourceBlocks, chapters).filter(
    (field) => field.kind === "text" && !field.signature,
  );
  assert.ok(candidates.length);
  const sampleFill = await renderBusinessDraft(
    draft,
    candidates.map((field, i) => ({
      id: String(i),
      chapter_id: field.chapterId,
      name: field.name,
      context: field.context,
      kind: field.kind,
      signature: 0,
      status: "filled",
      value_json: JSON.stringify(`样例字段[${i}]`),
    })),
    chapters,
  );
  assert.deepEqual(sampleFill.skipped, []);
  const sampleBook = await mergeTechnicalAndBusinessDocx(
    await minimalTech(),
    sampleFill.output,
  );
  const bookXml = await (
    await JSZip.loadAsync(sampleBook)
  )
    .file("word/document.xml")!
    .async("string");
  assert.ok(sampleFill.filled > 0);
  assert.equal(bookXml.match(/样例字段\[\d+\]/g)?.length, sampleFill.filled);
  writeFileSync(join(outDir, "s1-full-book.docx"), sampleBook);
  const blank = await syntheticBlank();
  const pngBytes = readFileSync(png);
  const filled = await renderBusinessDraft(
    blank,
    [
      {
        id: "f1",
        chapter_id: "c1",
        name: "投标人名称",
        context: "投标人名称：",
        status: "filled",
        value_json: JSON.stringify("示例科技有限公司"),
        signature: 0,
        kind: "text",
      },
      {
        id: "f2",
        chapter_id: "c1",
        name: "营业执照复印件",
        context: "营业执照复印件：",
        status: "filled",
        value_json: JSON.stringify("已附"),
        image_ids_json: JSON.stringify(["img-1"]),
        signature: 0,
        kind: "attachment",
      },
      {
        id: "f3",
        chapter_id: "c1",
        name: "姓名",
        context: "姓名 | 职务 · 姓名（第 1 行）",
        status: "filled",
        value_json: JSON.stringify("王五"),
        signature: 0,
        kind: "text",
      },
      {
        id: "f4",
        chapter_id: "c1",
        name: "职务",
        context: "姓名 | 职务 · 职务（第 1 行）",
        status: "filled",
        value_json: JSON.stringify("法定代表人"),
        signature: 0,
        kind: "text",
      },
    ],
    [{ id: "c1", startBlock: 0, endBlock: 3 }],
    () => [{ id: "img-1", bytes: pngBytes }],
  );
  writeFileSync(join(outDir, "filled-with-attachment.docx"), filled.output);

  const book = await mergeTechnicalAndBusinessDocx(
    await minimalTech(),
    filled.output,
  );
  writeFileSync(join(outDir, "full-book-smoke.docx"), book);

  assert.equal(filled.filled, 4);
  assert.deepEqual(filled.skipped, []);
  const media = (await JSZip.loadAsync(book)).file(
    /word\/media\/fullbook-.*\.png$/,
  );
  assert.equal(media.length, 1);
  assert.deepEqual(await media[0].async("nodebuffer"), pngBytes);
  const report = {
    sampleFilled: sampleFill.filled,
    sampleSkipped: sampleFill.skipped.length,
    formatRange: range,
    draftBytes: draft.byteLength,
    filled: filled.filled,
    skipped: filled.skipped,
    bookBytes: book.byteLength,
    at: new Date().toISOString(),
  };
  writeFileSync(
    join(outDir, "smoke-report.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
}

await main();
