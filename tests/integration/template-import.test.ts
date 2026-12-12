import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { confirmTemplate } from "../../apps/desktop/src/main/modules/template/template-field-edit";
import { importTemplateDraft } from "../../apps/desktop/src/main/modules/template/template-import";
import { readTemplateSummary } from "../../apps/desktop/src/main/modules/template/template-read";
import { rescanTemplateFields } from "../../apps/desktop/src/main/modules/template/template-field-store";
import { PREAMBLE_TITLE } from "../../apps/desktop/src/main/modules/template/template-chapters";
import { writeTemplateDraft } from "./support/template-draft";

test("导入商务底稿：切出章节、写边车文件并按版本落库", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-template-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("完整投标", undefined, "full");
    const folder = join(root, id);
    const file = join(root, "商务底稿.docx");
    await writeTemplateDraft(file);

    const summary = await importTemplateDraft(folder, file);
    expect(summary.version).toBe(1);
    expect(summary.status).toBe("review");
    expect(summary.sourceKind).toBe("imported");
    expect(summary.chapters.map((chapter) => chapter.title)).toEqual([
      PREAMBLE_TITLE,
      "投标函",
      "法定代表人身份证明",
    ]);
    expect(summary.blockCount).toBe(6);
    // 导入时已按本地规则扫过字段：「项目名称：」后留空算一个待填字段。
    expect(summary.fields.map((field) => field.name)).toEqual(["项目名称"]);
    expect(summary.chapters.map((chapter) => chapter.fieldCount)).toEqual([
      1, 0, 0,
    ]);

    // 边车文件与两份底稿都在版本目录里，基线底稿只读。
    const versionDir = join(folder, "template", "v1");
    expect(readFileSync(join(versionDir, "chapters.json"), "utf8")).toContain(
      "投标函",
    );
    expect(readFileSync(join(versionDir, "fields.json"), "utf8")).toContain(
      "项目名称",
    );
    expect(readFileSync(join(versionDir, "draft.docx")).length).toBeGreaterThan(
      0,
    );
    expect(readFileSync(join(versionDir, "blank.docx")).length).toBeGreaterThan(
      0,
    );

    // 再次导入生成新版本，读取摘要取最高版本，旧版本目录保留。
    confirmTemplate(folder);
    expect(store.open(id)?.steps.template).toBe("completed");
    const second = await importTemplateDraft(folder, file);
    expect(store.open(id)?.steps.template).toBe("in_progress");
    expect(second.version).toBe(2);
    expect(readTemplateSummary(folder)?.version).toBe(2);
    expect(
      readFileSync(join(folder, "template", "v1", "chapters.json")).length,
    ).toBeGreaterThan(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("重扫字段可重复执行，不会堆积重复候选", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-template-scan-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("完整投标", undefined, "full");
    const folder = join(root, id);
    const file = join(root, "商务底稿.docx");
    await writeTemplateDraft(file);
    await importTemplateDraft(folder, file);

    const first = await rescanTemplateFields(folder);
    const second = await rescanTemplateFields(folder);
    expect(first.fields).toHaveLength(1);
    expect(second.fields).toHaveLength(1);
    expect(second.fields[0].name).toBe("项目名称");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("不是 Word 的底稿给出原因，不留下模版记录", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-template-bad-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("完整投标", undefined, "full");
    const folder = join(root, id);
    const file = join(root, "损坏.docx");
    writeFileSync(file, "这不是 Word 文档");

    await expect(importTemplateDraft(folder, file)).rejects.toThrow(
      /无法读取所选文件/,
    );
    expect(readTemplateSummary(folder)).toBeNull();

    await expect(
      importTemplateDraft(folder, join(root, "文件.pdf")),
    ).rejects.toThrow(/只支持 .docx/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("目录未确认时，底稿章节按独立编号保存", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-template-match-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("完整投标", undefined, "full");
    const folder = join(root, id);
    const file = join(root, "商务底稿.docx");
    await writeTemplateDraft(file);

    // 目录尚未确认：全部章节按独立章节处理。
    const before = await importTemplateDraft(folder, file);
    expect(before.chapters.every((chapter) => !chapter.inOutline)).toBe(true);
    expect(before.chapters.map((chapter) => chapter.id)).toEqual([
      "draft:0",
      "draft:1",
      "draft:2",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
