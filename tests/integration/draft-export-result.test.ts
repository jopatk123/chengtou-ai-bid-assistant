import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/draft-export-file";
import { measureDraftExport } from "../../apps/desktop/src/main/draft-export-stats";
import { PROJECT_SCHEMA_VERSION } from "../../apps/desktop/src/main/project-schema";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { prepareWritingProject, runModelBody } from "./support/writing-project";

/** 已采用一节正文并导出草稿的项目；第二节没有正文，导出件里留一处待填写占位。 */
async function exportedProject() {
  const project = await prepareWritingProject();
  const { adopt } = await runModelBody(
    project,
    project.chapters[0],
    "巡检记录按月归档。",
  );
  adopt();
  const page = await readDraftExportPage(project.folder);
  if (page.review.status !== "ready") throw new Error("采用后应可导出");
  await publishDraftExport(project.folder, page.review.reviewKey);
  return project;
}

test("导出记录的字数和待填写数量取自导出件，原文件被改动后仍保留", async () => {
  const project = await exportedProject();
  try {
    const { latest } = await readDraftExportPage(project.folder);
    if (!latest) throw new Error("导出后应有记录");
    const path = await verifiedDraftExportPath(project.folder, latest.id);
    const measured = await measureDraftExport(readFileSync(path));
    expect(latest).toMatchObject({ fileStatus: "verified", isCurrent: true });
    expect(latest.words).toBe(measured.words);
    expect(latest.placeholders).toBe(measured.placeholders);
    expect(latest.placeholders).toBe(1);
    expect(latest.words).toBeGreaterThan(0);

    writeFileSync(path, "用户手工修改的副本");
    const changed = await readDraftExportPage(project.folder);
    expect(changed.latest).toMatchObject({
      fileStatus: "changed",
      words: measured.words,
      placeholders: 1,
    });
  } finally {
    project.cleanup();
  }
});

test("V41 项目的旧导出记录升级后没有统计，新导出照常记录", async () => {
  const project = await exportedProject();
  try {
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec(`ALTER TABLE draft_export_file DROP COLUMN words;
        ALTER TABLE draft_export_file DROP COLUMN placeholders;
        ALTER TABLE draft_export_file ADD COLUMN pending_count INTEGER NOT NULL DEFAULT 0;
        PRAGMA user_version=41;`);
    } finally {
      db.close();
    }

    expect(new ProjectStore(project.root).open(project.id)?.id).toBe(
      project.id,
    );
    const upgraded = new DatabaseSync(join(project.folder, "project.db"), {
      readOnly: true,
    });
    try {
      expect(upgraded.prepare("PRAGMA user_version").get()?.user_version).toBe(
        PROJECT_SCHEMA_VERSION,
      );
      expect(
        upgraded
          .prepare("SELECT name FROM pragma_table_info('draft_export_file')")
          .all()
          .map((column) => String(column.name)),
      ).toEqual([
        "sequence",
        "snapshot_id",
        "mode",
        "sha256",
        "published_at",
        "words",
        "placeholders",
      ]);
    } finally {
      upgraded.close();
    }
    // 旧记录都是草稿，重建表后类型按草稿补齐。
    expect((await readDraftExportPage(project.folder)).latest).toMatchObject({
      mode: "draft",
      words: null,
      placeholders: null,
    });

    // 改动正文后重新导出，新记录带统计。
    const { adopt } = await runModelBody(
      project,
      project.chapters[1],
      "修复工序逐项验收。",
    );
    adopt();
    const page = await readDraftExportPage(project.folder);
    if (page.review.status !== "ready") throw new Error("采用后应可导出");
    await publishDraftExport(project.folder, page.review.reviewKey);
    const { latest } = await readDraftExportPage(project.folder);
    expect(latest).toMatchObject({
      fileStatus: "verified",
      isCurrent: true,
      placeholders: 0,
    });
    expect(latest?.words).toBeGreaterThan(0);
  } finally {
    project.cleanup();
  }
});
