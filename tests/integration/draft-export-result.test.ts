import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/modules/export/draft-export-file";
import { measureDraftExport } from "../../apps/desktop/src/main/modules/export/draft-export-stats";
import { previewDraftExport } from "../../apps/desktop/src/main/modules/export/draft-export";
import {
  migrateProject,
  PROJECT_SCHEMA_VERSION,
} from "../../apps/desktop/src/main/project-schema";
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
      db.exec(`ALTER TABLE draft_export_file RENAME TO current_file;
        CREATE TABLE draft_export_file (
          sequence INTEGER PRIMARY KEY,
          snapshot_id TEXT NOT NULL UNIQUE REFERENCES draft_export_snapshot(id),
          sha256 TEXT NOT NULL,
          published_at TEXT NOT NULL,
          pending_count INTEGER NOT NULL
        );
        INSERT INTO draft_export_file
          SELECT sequence, snapshot_id, sha256, published_at, 1 FROM current_file;
        DROP TABLE current_file;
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
      fileStatus: "verified",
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

test("历史只展示最近 20 份，较早的文件和记录仍可校验", async () => {
  const project = await exportedProject();
  try {
    const store = new ProjectStore(project.root);
    const { latest: first } = await readDraftExportPage(project.folder);
    if (!first) throw new Error("缺少首份导出");
    for (let i = 1; i <= 20; i++) {
      store.rename(project.id, "归档版本" + i);
      const review = previewDraftExport(project.folder);
      if (review.status !== "ready") throw new Error("应可导出");
      await publishDraftExport(project.folder, review.reviewKey);
    }
    const { history } = await readDraftExportPage(project.folder);
    expect(history).toHaveLength(20);
    expect(
      history.every(
        (row) => row.id !== first.id && row.fileStatus === "verified",
      ),
    ).toBe(true);
    expect(history[0].isCurrent).toBe(true);
    expect(await verifiedDraftExportPath(project.folder, first.id)).toBe(
      join(project.folder, "exports", first.fileName),
    );
  } finally {
    project.cleanup();
  }
});

test("旧记录无法完整迁移时回滚，保留原表和版本", async () => {
  const project = await exportedProject();
  try {
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec(`CREATE TABLE old_file AS
          SELECT sequence,snapshot_id,sha256,published_at,words,placeholders FROM draft_export_file;
        DROP TABLE draft_export_file;
        ALTER TABLE old_file RENAME TO draft_export_file;
        UPDATE draft_export_file SET words=-1;
        PRAGMA user_version=44;`);
      expect(() => migrateProject(db)).toThrow(/CHECK/);
      expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(44);
      expect(db.prepare("SELECT words FROM draft_export_file").all()).toEqual([
        { words: -1 },
      ]);
    } finally {
      db.close();
    }
  } finally {
    project.cleanup();
  }
});

test("交付件可直接保存，重复打开保留修改，移走后从原件恢复", async () => {
  const project = await exportedProject();
  try {
    const { draftDeliveryPath } =
      await import("../../apps/desktop/src/main/modules/export/draft-export-file");
    const { latest } = await readDraftExportPage(project.folder);
    const id = latest!.id;
    const path = await draftDeliveryPath(project.folder, id);
    const archive = await verifiedDraftExportPath(project.folder, id);
    expect(path).toBe(
      join(project.folder, "exports", "交付", id, latest!.deliveryName),
    );
    expect(readFileSync(path)).toEqual(readFileSync(archive));
    writeFileSync(path, "手工调整");
    expect(
      readFileSync(await draftDeliveryPath(project.folder, id), "utf8"),
    ).toBe("手工调整");
    expect((await readDraftExportPage(project.folder)).latest?.fileStatus).toBe(
      "verified",
    );
    rmSync(path);
    expect(readFileSync(await draftDeliveryPath(project.folder, id))).toEqual(
      readFileSync(archive),
    );
  } finally {
    project.cleanup();
  }
});
