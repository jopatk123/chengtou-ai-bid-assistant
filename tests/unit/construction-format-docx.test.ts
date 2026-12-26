import { expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import JSZip from "jszip";
import { extractTemplateBlocks } from "../../apps/desktop/src/main/infra/content/docx-blocks";
import {
  applyConstructionHeaderValues,
  buildConstructionFormatDocx,
} from "../../apps/desktop/src/main/modules/template/construction-format-docx";
import { chaptersFromBlocks } from "../../apps/desktop/src/main/modules/template/template-chapters";
import { extractTemplateFromTender } from "../../apps/desktop/src/main/modules/template/template-extract";
import { scanTemplateFields } from "../../apps/desktop/src/main/modules/template/template-scan";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

test("施工第八章空白底稿可切章并扫到投标函与清单空位", async () => {
  const buffer = await buildConstructionFormatDocx();
  const blocks = await extractTemplateBlocks(buffer);
  const chapters = chaptersFromBlocks(blocks, "施工格式").map(
    (chapter, index) => ({
      id: "c" + index,
      startBlock: chapter.startBlock,
      endBlock: chapter.endBlock,
      title: chapter.title,
    }),
  );
  expect(chapters.map((chapter) => chapter.title)).toEqual(
    expect.arrayContaining([
      "一、投标函",
      "二、投标函附录",
      "六、已标价工程量清单",
      "七、项目管理机构",
      "九、施工组织设计",
    ]),
  );
  const names = scanTemplateFields(blocks, chapters).map((field) => field.name);
  expect(names).toEqual(
    expect.arrayContaining([
      "招标人",
      "致",
      "工期",
      "项目负责人",
      "投标总价（小写）",
      "投标总价（大写）",
      "金额（元）",
      "计划工期",
      "缺陷责任期",
      "姓名",
      "职务",
      "法定代表人身份证人像面",
      "授权代表身份证人像面",
      "法定代表人授权委托书",
      "投标保证金凭证",
      "日期",
      "财务审计报告",
      "纳税凭证",
      "社保缴纳凭证",
    ]),
  );
  expect(names.filter((name) => name === "姓名")).toHaveLength(1);
  expect(names).not.toContain("采购包");
  expect(names.some((name) => name.includes("如中标"))).toBe(false);
  const attachments = scanTemplateFields(blocks, chapters)
    .filter((field) =>
      [
        "法定代表人身份证人像面",
        "授权代表身份证人像面",
        "财务审计报告",
      ].includes(field.name),
    )
    .map((field) => field.kind);
  expect(attachments).toEqual(["attachment", "attachment", "attachment"]);
});

test("施工第八章底稿有页眉页脚、页码，一至九各自另起一页", async () => {
  const zip = await JSZip.loadAsync(await buildConstructionFormatDocx());
  const names = Object.keys(zip.files);
  expect(names).toEqual(
    expect.arrayContaining([
      "word/header1.xml",
      "word/footer1.xml",
      "word/document.xml",
    ]),
  );
  const header = await zip.file("word/header1.xml")!.async("string");
  const footer = await zip.file("word/footer1.xml")!.async("string");
  const doc = await zip.file("word/document.xml")!.async("string");
  const styles = await zip.file("word/styles.xml")!.async("string");
  const rels = await zip.file("word/_rels/document.xml.rels")!.async("string");
  expect(header).toContain("招标编号");
  expect(header).toContain("投标文件");
  expect(footer).toContain("PAGE");
  expect(footer).toContain("第 ");
  expect(rels).toContain('Target="header1.xml"');
  expect(rels).toContain('Target="footer1.xml"');
  expect(rels).toContain('Target="headerFirst.xml"');
  expect(doc).toContain('<w:headerReference w:type="default" r:id="rId2"/>');
  expect(doc).toContain('<w:footerReference w:type="default" r:id="rId3"/>');
  expect(doc).toContain('<w:headerReference w:type="first" r:id="rId4"/>');
  expect(doc).toContain("<w:titlePg/>");
  expect(doc).toContain('<w:pgNumType w:fmt="decimal" w:start="1"/>');
  expect(styles).toContain('w:styleId="Heading2"');
  expect(styles).toContain('w:styleId="Heading3"');
  expect(doc).toMatch(/<w:pStyle w:val="DraftTitle"\/>[\s\S]*投 标 文 件/);
  expect(doc).toContain("第八章 投标文件格式");
  expect(doc).toContain("目录");
  expect(doc).toContain("PAGEREF Ch1_Letter");
  expect(doc).toContain('w:val="dashed"');
  expect(doc).toContain("w:trHeight");
  expect(doc).toContain("我方承诺在投标有效期内不修改、撤销投标文件");
  expect(doc.match(/<w:pageBreakBefore\/>/g)?.length).toBe(10);
  expect(doc).toMatch(
    /<w:pageBreakBefore\/>[\s\S]{0,160}<w:t xml:space="preserve">一、投标函/,
  );
});

test("施工招标只有 PDF 时按第八章重建底稿", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-construction-extract-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("五里抽章", undefined, "full");
    const folder = store.projectFolder(id);
    const db = new DatabaseSync(join(folder, "project.db"));
    db.prepare(
      `INSERT INTO source_file (id, original_name, stored_path, size_bytes, sha256, imported_at, generation, role)
       VALUES (?,?,?,?,?,?,?,?)`,
    ).run(
      "src-pdf",
      "五里高新园商办综合体项目.pdf",
      "sources/originals/src-pdf.pdf",
      100,
      "sha-construction-pdf",
      new Date().toISOString(),
      1,
      "tender",
    );
    db.prepare(
      `INSERT INTO source_block (source_file_id, generation, ordinal, content_json)
       VALUES (?,?,?,?)`,
    ).run(
      "src-pdf",
      1,
      0,
      JSON.stringify({
        ordinal: 0,
        kind: "heading",
        text: "第八章 投标文件格式",
      }),
    );
    db.prepare(
      `INSERT INTO source_block (source_file_id, generation, ordinal, content_json)
       VALUES (?,?,?,?)`,
    ).run(
      "src-pdf",
      1,
      1,
      JSON.stringify({
        ordinal: 1,
        kind: "paragraph",
        text: "福建省房屋建筑和市政基础设施工程标准施工招标文件（2022年版）。建筑工程施工总承包。已标价工程量清单。",
      }),
    );
    db.close();
    const result = await extractTemplateFromTender(folder);
    expect(result).toMatchObject({
      status: "imported",
      reconstructed: true,
    });
    if (result.status !== "imported") throw new Error("应重建施工格式");
    expect(result.template.chapters.map((chapter) => chapter.title)).toEqual(
      expect.arrayContaining(["一、投标函", "六、已标价工程量清单"]),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("施工页眉三个空位按顺序写入招标编号、项目和投标人", () => {
  const xml =
    "招标编号：＿＿＿＿＿＿    ＿＿＿＿＿＿投标文件    投标人：＿＿＿＿＿＿";
  expect(
    applyConstructionHeaderValues(xml, {
      bidNo: "晋建施招1",
      project: "五里高新园",
      bidder: "闽鑫恒泰",
    }),
  ).toBe("招标编号：晋建施招1    五里高新园投标文件    投标人：闽鑫恒泰");
});

test("施工页眉把公司名里的 & 转义成 Word 文本，不打断 XML", () => {
  const xml =
    "<w:t>招标编号：＿＿＿＿＿＿    ＿＿＿＿＿＿投标文件    投标人：＿＿＿＿＿＿</w:t>";
  expect(
    applyConstructionHeaderValues(xml, {
      bidNo: "GC-2024-001",
      project: "A & B 项目",
      bidder: "闽南宏屹建设集团有限公司 & Co.",
    }),
  ).toBe(
    "<w:t>招标编号：GC-2024-001    A &amp; B 项目投标文件    投标人：闽南宏屹建设集团有限公司 &amp; Co.</w:t>",
  );
});
