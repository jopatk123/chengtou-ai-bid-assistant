import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import JSZip from "jszip";
import { expect, test } from "vitest";
import { finalExportBlockers } from "@chengtou/contracts";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/modules/export/draft-export-file";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { prepareWritingProject, runModelBody } from "./support/writing-project";

/** 只采用第一节正文：第二节没有正文，导出件里留一处待填写占位。 */
async function partiallyWrittenProject() {
  const project = await prepareWritingProject();
  const { adopt } = await runModelBody(
    project,
    project.chapters[0],
    "巡检记录按月归档。",
  );
  adopt();
  return project;
}

/** 每一节都采用正文：导出件里没有待填写占位，可以出定稿。 */
async function fullyWrittenProject(body = "修复工序逐项验收。") {
  const project = await partiallyWrittenProject();
  const { adopt } = await runModelBody(project, project.chapters[1], body);
  adopt();
  return project;
}

test("有缺项的正文不出定稿件，并按章节和缺项说明原因", async () => {
  const project = await partiallyWrittenProject();
  try {
    const page = await readDraftExportPage(project.folder);
    if (page.review.status !== "ready") throw new Error("采用后应可预检");
    const blockers = finalExportBlockers(page.review);
    expect(blockers.join()).toContain("待填写");
    expect(page.checklist).toMatchObject([
      { step: "writing", tasks: ["补充正文"] },
    ]);
    // 草稿照常导出，草稿侧不受这些缺项影响。
    await publishDraftExport(project.folder, page.review.reviewKey);

    await expect(
      publishDraftExport(project.folder, page.review.reviewKey, {
        mode: "final",
      }),
    ).rejects.toThrow("定稿不予导出");
    const after = await readDraftExportPage(project.folder);
    expect(after.history.map(({ mode }) => mode)).toEqual(["draft"]);
    expect(
      existsSync(
        join(project.folder, "exports", `技术标草稿-${after.latest?.id}.docx`),
      ),
    ).toBe(true);
  } finally {
    project.cleanup();
  }
});

test("没有缺项时出定稿件，同一快照的草稿与定稿各留一条记录", async () => {
  const project = await fullyWrittenProject();
  try {
    const page = await readDraftExportPage(project.folder);
    if (page.review.status !== "ready") throw new Error("采用后应可预检");
    expect(finalExportBlockers(page.review)).toEqual([]);
    expect(page.checklist).toEqual([]);
    await publishDraftExport(project.folder, page.review.reviewKey);
    await publishDraftExport(project.folder, page.review.reviewKey, {
      mode: "final",
    });

    const saved = await readDraftExportPage(project.folder);
    expect(saved.history.map(({ mode }) => mode)).toEqual(["final", "draft"]);
    // 两种导出件来自同一快照，文件名按类型区分。
    const [final, draft] = saved.history;
    expect(draft.id).toBe(final.id);
    expect(final.fileName).toBe(`技术标定稿-${final.id}.docx`);
    expect(draft.fileName).toBe(`技术标草稿-${draft.id}.docx`);
    expect(final).toMatchObject({ fileStatus: "verified", placeholders: 0 });
    const path = await verifiedDraftExportPath(
      project.folder,
      final.id,
      "final",
    );
    const bytes = readFileSync(path);
    const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain("技术标");
    expect(xml).toContain("巡检记录按月归档。");
    expect(xml).toContain("修复工序逐项验收。");
    expect(xml).toContain(" TOC ");
    expect(xml).toContain(" PAGEREF ");
    expect(xml).not.toMatch(/草稿|不可作为定稿|待补齐或复核|依据：/);
    const draftPath = await verifiedDraftExportPath(project.folder, draft.id);
    const draftZip = await JSZip.loadAsync(readFileSync(draftPath));
    expect(await draftZip.file("word/document.xml")!.async("string")).toContain(
      "不可作为定稿",
    );
    rmSync(path);
    await publishDraftExport(project.folder, page.review.reviewKey, {
      mode: "final",
    });
    expect(readFileSync(path)).toEqual(bytes);
    // 最近一次是定稿。
    expect(saved.latest?.mode).toBe("final");
  } finally {
    project.cleanup();
  }
});

test("导出记录按保存时间倒序，文件被移走后该条标为缺失", async () => {
  const project = await fullyWrittenProject();
  try {
    const page = await readDraftExportPage(project.folder);
    if (page.review.status !== "ready") throw new Error("采用后应可预检");
    await publishDraftExport(project.folder, page.review.reviewKey);
    await publishDraftExport(project.folder, page.review.reviewKey, {
      mode: "final",
    });
    const saved = await readDraftExportPage(project.folder);
    const [newest, older] = saved.history;
    expect(newest.mode).toBe("final");
    expect(newest.publishedAt >= older.publishedAt).toBe(true);
    expect(newest.fileStatus).toBe("verified");
    expect(older.fileStatus).toBe("verified");

    rmSync(join(project.folder, "exports", newest.fileName));
    const missing = await readDraftExportPage(project.folder);
    expect(missing.history.map(({ fileStatus }) => fileStatus)).toEqual([
      "missing",
      "verified",
    ]);
    // 缺失的那条仍保留当时的统计，重建文件后可恢复。
    expect(missing.history[0].placeholders).toBe(0);
  } finally {
    project.cleanup();
  }
});

test("已采用的正文中保留待填写时，预检指明章节且不生成定稿", async () => {
  const project = await fullyWrittenProject("修复时间为【待填写】。");
  try {
    const { review } = await readDraftExportPage(project.folder);
    if (review.status !== "ready") throw new Error("采用后应可预检");
    const title = review.snapshot.chapters[1].title;
    expect(finalExportBlockers(review)).toEqual([
      expect.stringContaining(title),
    ]);
    await expect(
      publishDraftExport(project.folder, review.reviewKey, { mode: "final" }),
    ).rejects.toThrow(title);
    expect(readdirSync(join(project.folder, "exports"))).toEqual([]);
    expect((await readDraftExportPage(project.folder)).history).toEqual([]);
    await publishDraftExport(project.folder, review.reviewKey);
    expect(
      (await readDraftExportPage(project.folder)).latest?.placeholders,
    ).toBe(1);
  } finally {
    project.cleanup();
  }
});

test("导出步骤只随成功导出和项目版本变化，单独导出定稿也能完成", async () => {
  const project = await partiallyWrittenProject();
  const store = new ProjectStore(project.root);
  const status = () => store.open(project.id)?.steps.export;
  try {
    const { review } = await readDraftExportPage(project.folder);
    if (review.status !== "ready") throw new Error("采用后应可预检");
    await expect(
      publishDraftExport(project.folder, review.reviewKey, { mode: "final" }),
    ).rejects.toThrow("定稿不予导出");
    expect(status()).toBe("not_started");
    await publishDraftExport(project.folder, review.reviewKey);
    expect(status()).toBe("completed");
    const other = await runModelBody(
      project,
      project.chapters[1],
      "修复后逐项验收。",
    );
    other.adopt();
    expect(status()).toBe("stale");
    const next = await readDraftExportPage(project.folder);
    if (next.review.status !== "ready") throw new Error("新正文应可导出");
    await publishDraftExport(project.folder, next.review.reviewKey, {
      mode: "final",
    });
    expect(store.list()[0].steps.export).toBe("completed");
    expect(status()).toBe("completed");
    await expect(
      publishDraftExport(project.folder, review.reviewKey),
    ).rejects.toThrow("导出依据已变化");
    expect(status()).toBe("completed");
    // 模拟旧版重导晚于本次定稿完成，记录顺序变化不应改变当前版本的完成状态。
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec("UPDATE draft_export_file SET sequence=3 WHERE mode='draft'");
    } finally {
      db.close();
    }
    expect((await readDraftExportPage(project.folder)).latest?.isCurrent).toBe(
      false,
    );
    expect(status()).toBe("completed");
    store.rename(project.id, "另一个项目名");
    expect(status()).toBe("stale");
  } finally {
    project.cleanup();
  }
});

test("AI 补写的待核实标记进入清单并阻止定稿", async () => {
  const project = await fullyWrittenProject("人员【待核实：负责人】。");
  try {
    const { review, checklist } = await readDraftExportPage(project.folder);
    if (review.status !== "ready") throw Error("采用后应可预检");
    expect(review.snapshot.countUnverified).toBe(true);
    expect(checklist.flatMap((g) => g.tasks).join()).toContain(
      "待核实：负责人",
    );
    await expect(
      publishDraftExport(project.folder, review.reviewKey, { mode: "final" }),
    ).rejects.toThrow("待核实");
  } finally {
    project.cleanup();
  }
});
