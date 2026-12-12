import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { finalExportBlockers } from "@chengtou/contracts";
import {
  publishDraftExport,
  readDraftExportPage,
} from "../../apps/desktop/src/main/draft-export-file";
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
async function fullyWrittenProject() {
  const project = await partiallyWrittenProject();
  const { adopt } = await runModelBody(
    project,
    project.chapters[1],
    "修复工序逐项验收。",
  );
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
    await publishDraftExport(project.folder, page.review.reviewKey);
    await publishDraftExport(project.folder, page.review.reviewKey, {
      mode: "final",
    });

    const saved = await readDraftExportPage(project.folder);
    expect(saved.history.map(({ mode }) => mode)).toEqual(["final", "draft"]);
    // 两种导出件来自同一快照，文件名按类型区分。
    const [draft, final] = saved.history.sort((a, b) =>
      a.mode < b.mode ? -1 : 1,
    );
    expect(draft.id).toBe(final.id);
    expect(final.fileName).toBe(`技术标定稿-${final.id}.docx`);
    expect(draft.fileName).toBe(`技术标草稿-${draft.id}.docx`);
    expect(final).toMatchObject({ fileStatus: "verified", placeholders: 0 });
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
