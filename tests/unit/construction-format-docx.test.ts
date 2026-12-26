import { expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { extractTemplateBlocks } from "../../apps/desktop/src/main/infra/content/docx-blocks";
import { buildConstructionFormatDocx } from "../../apps/desktop/src/main/modules/template/construction-format-docx";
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
      "姓名",
      "职务",
      "法定代表人身份证人像面",
      "授权代表身份证人像面",
      "法定代表人授权委托书",
      "财务审计报告",
      "纳税凭证",
      "社保缴纳凭证",
    ]),
  );
  expect(names.filter((name) => name === "姓名")).toHaveLength(1);
  expect(names).not.toContain("采购包");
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
