import { chmodSync, copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
  confirmTemplate,
  mergeTemplateFields,
  previewTemplateChapter,
  reopenTemplate,
  setTemplateFieldNa,
  splitTemplateField,
  updateTemplateField,
} from "../../apps/desktop/src/main/modules/template/template-field-edit";
import { importTemplateDraft } from "../../apps/desktop/src/main/modules/template/template-import";
import { readTemplateSummary } from "../../apps/desktop/src/main/modules/template/template-read";
import { rescanTemplateFields } from "../../apps/desktop/src/main/modules/template/template-field-store";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { writeTemplateDraft } from "./support/template-draft";

const labels = ["项目名称", "投标人名称", "项目编号"];

async function setup() {
  const root = mkdtempSync(join(tmpdir(), "bid-field-edit-"));
  const store = new ProjectStore(root);
  const { id } = store.create("完整投标", undefined, "full");
  const folder = join(root, id);
  const draft = join(root, "商务底稿.docx");
  await writeTemplateDraft(draft, labels);
  await importTemplateDraft(folder, draft);
  return {
    folder,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function fields(folder: string) {
  return readTemplateSummary(folder)!.fields;
}

function stepStatus(folder: string): string {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return String(
      db
        .prepare("SELECT status FROM step_state WHERE step_key='template'")
        .get()?.status,
    );
  } finally {
    db.close();
  }
}

test("改字段定义：名称、归属、填法、必填与说明写回，签章位一律人工", async () => {
  const { folder, cleanup } = await setup();
  try {
    const [first] = fields(folder);
    const chapters = readTemplateSummary(folder)!.chapters;
    const summary = updateTemplateField(folder, first.id, {
      name: "招标项目名称",
      fillBy: "ai",
      kind: "attachment",
      chapterId: chapters[1].id,
      required: true,
      signature: true,
      instruction: "按招标公告填写",
    });
    expect(summary.fields[0]).toMatchObject({
      id: first.id,
      name: "招标项目名称",
      chapterId: chapters[1].id,
      kind: "attachment",
      fillBy: "manual",
      signature: true,
      required: true,
      instruction: "按招标公告填写",
      version: 2,
      status: "pending",
    });
    expect(summary.chapters.map((c) => c.fieldCount)).toEqual([2, 1, 0]);
    expect(() => updateTemplateField(folder, first.id, { name: "" })).toThrow(
      /字段名称/,
    );
    expect(() =>
      updateTemplateField(folder, first.id, { chapterId: "不存在的章节" }),
    ).toThrow(/归属章节/);
  } finally {
    cleanup();
  }
});

test("合并同义字段共用值，拆分异义字段不再共用一个值", async () => {
  const { folder, cleanup } = await setup();
  try {
    const before = fields(folder);
    const merged = mergeTemplateFields(
      folder,
      [before[0].id, before[1].id],
      "项目与投标人名称",
    );
    expect(merged.fields.map((f) => f.context)).toEqual(
      before.map((f) => f.context),
    );
    expect(merged.fields[1].sharedGroupKey).toBe(before[0].id);
    const kept = merged.fields.find((f) => f.id === before[0].id)!;
    expect(kept.name).toBe("项目与投标人名称");
    expect(kept.sharedGroupKey).toBe(before[0].id);

    const split = splitTemplateField(folder, kept.id, [
      "项目名称",
      "投标人名称",
    ]);
    expect(split.fields).toHaveLength(3);
    expect(split.fields[0].name).toBe("项目名称");
    expect(split.fields[0].sharedGroupKey).toBeUndefined();
    expect(split.fields.filter((f) => f.sharedGroupKey)).toHaveLength(0);
    expect(() =>
      mergeTemplateFields(folder, [before[0].id], "只有一个"),
    ).toThrow(/至少需要两个字段/);
    expect(() =>
      splitTemplateField(folder, before[0].id, ["同名", "同名"]),
    ).toThrow(/不能重复/);
  } finally {
    cleanup();
  }
});

test("不适用须给理由，撤销后回到待处理，确认与预览都按状态给出结果", async () => {
  const { folder, cleanup } = await setup();
  try {
    const [first] = fields(folder);
    expect(() => setTemplateFieldNa(folder, first.id, "")).toThrow(/理由/);
    const marked = setTemplateFieldNa(folder, first.id, "本项目不要求");
    expect(marked.fields[0]).toMatchObject({
      status: "na",
      naReason: "本项目不要求",
    });
    const chapterId = marked.fields[0].chapterId;
    const preview = previewTemplateChapter(folder, chapterId);
    expect(preview.status).toBe("ready");
    if (preview.status !== "ready") throw new Error("预览应就绪");
    expect(preview.lines[0].text).toContain("不适用（本项目不要求）");
    expect(preview.lines[1].text).toContain("AI 出候选");

    const restored = setTemplateFieldNa(folder, first.id, null);
    expect(restored.fields[0]).toMatchObject({ status: "pending" });
    expect(restored.fields[0].naReason).toBeUndefined();
    expect(previewTemplateChapter(folder, "不存在的章节")).toEqual({
      status: "chapter_required",
    });
  } finally {
    cleanup();
  }
});

test("确认后步骤完成且编辑被拦住；撤销确认可继续编辑", async () => {
  const { folder, cleanup } = await setup();
  try {
    const [first] = fields(folder);
    const confirmed = confirmTemplate(folder);
    expect(confirmed.status).toBe("confirmed");
    expect(stepStatus(folder)).toBe("completed");
    expect(() =>
      updateTemplateField(folder, first.id, { name: "还想改" }),
    ).toThrow(/重新编辑/);
    await expect(rescanTemplateFields(folder)).rejects.toThrow(/重新编辑/);
    expect(() => confirmTemplate(folder)).toThrow(/已经确认/);

    const reopened = reopenTemplate(folder);
    expect(reopened.status).toBe("review");
    expect(stepStatus(folder)).toBe("in_progress");
    expect(
      updateTemplateField(folder, first.id, { name: "改回来了" }).fields[0]
        .name,
    ).toBe("改回来了");
  } finally {
    cleanup();
  }
});

test("全部字段不适用时拒绝确认", async () => {
  const { folder, cleanup } = await setup();
  try {
    for (const field of fields(folder))
      setTemplateFieldNa(folder, field.id, "不适用");
    expect(() => confirmTemplate(folder)).toThrow(/至少保留一个字段/);
  } finally {
    cleanup();
  }
});

test("重扫保留人工编辑；底稿里消失的定义标待复核而不整体清空", async () => {
  const { folder, cleanup } = await setup();
  try {
    const [first] = fields(folder);
    updateTemplateField(folder, first.id, {
      name: "人工改过的名称",
      fillBy: "rule",
      required: true,
    });
    // 用少一个字段的底稿替换当前版本，再重扫。
    const draft = join(folder, "template", "v1", "draft.docx");
    const replacement = join(folder, "替换底稿.docx");
    await writeTemplateDraft(replacement, labels.slice(0, 2));
    chmodSync(draft, 0o600);
    copyFileSync(replacement, draft);
    chmodSync(draft, 0o400);
    const after = await rescanTemplateFields(folder);
    expect(after.fields).toHaveLength(3);
    expect(after.fields[0]).toMatchObject({
      id: first.id,
      name: "人工改过的名称",
      fillBy: "rule",
      required: true,
    });
    expect(after.fields.find((f) => f.status === "stale")?.name).toBe(
      "项目编号",
    );
    const second = await rescanTemplateFields(folder);
    expect(second.fields).toHaveLength(3);
    expect(
      second.fields.filter((f) => f.name === "人工改过的名称"),
    ).toHaveLength(1);
  } finally {
    cleanup();
  }
});

test("批量不适用一次提交，错误位置不会导致部分提交", async () => {
  const { folder, cleanup } = await setup();
  try {
    const ids = fields(folder)
      .slice(0, 2)
      .map((f) => f.id);
    expect(() =>
      setTemplateFieldNa(
        folder,
        [...ids, "00000000-0000-4000-8000-000000000000"],
        "不要求",
      ),
    ).toThrow();
    expect(fields(folder).every((f) => f.status === "pending")).toBe(true);
    expect(
      setTemplateFieldNa(folder, ids, "不要求").fields.filter(
        (f) => f.status === "na",
      ),
    ).toHaveLength(2);
    expect(
      setTemplateFieldNa(folder, ids, null).fields.every(
        (f) => f.status === "pending",
      ),
    ).toBe(true);
  } finally {
    cleanup();
  }
});
