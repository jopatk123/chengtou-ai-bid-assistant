import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import JSZip from "jszip";
import { expect, test } from "vitest";
import { renderFrozenDraftExport } from "../../apps/desktop/src/main/modules/export/draft-export";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/modules/export/draft-export-file";
import { prepareWritingProject, runModelBody } from "./support/writing-project";

/** 已采用一节正文并导出草稿的项目，连同导出时锁定的快照。 */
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
  return { project, snapshot: page.review.snapshot };
}

test("导出件写入目录页、章节书签和页码引用域，重导逐字节一致", async () => {
  const { project, snapshot } = await exportedProject();
  try {
    expect(snapshot.toc).toBe("front-matter-v1");
    const { latest } = await readDraftExportPage(project.folder);
    if (!latest) throw new Error("导出后应有记录");
    expect(latest.pageStatus).toBe("pending_update");

    const path = await verifiedDraftExportPath(project.folder, latest.id);
    const published = readFileSync(path);
    const zip = await JSZip.loadAsync(published, { checkCRC32: true });
    const document = await zip.file("word/document.xml")!.async("string");
    expect(document).toContain(" TOC ");
    expect(document).toContain(" PAGEREF ");
    expect(document.match(/<w:bookmarkStart /g)).toHaveLength(
      snapshot.chapters.length,
    );
    expect(document.match(/<w:bookmarkEnd /g)).toHaveLength(
      snapshot.chapters.length,
    );
    expect(
      await renderFrozenDraftExport(project.folder, latest.id, {
        publishing: true,
      }),
    ).toEqual(published);
  } finally {
    project.cleanup();
  }
});

test("目录页加入之前的快照导出的文件不提示更新域", async () => {
  const { project } = await exportedProject();
  try {
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec(
        "UPDATE draft_export_snapshot SET snapshot_json = json_remove(snapshot_json, '$.toc')",
      );
    } finally {
      db.close();
    }
    expect((await readDraftExportPage(project.folder)).latest?.pageStatus).toBe(
      "not_generated",
    );
  } finally {
    project.cleanup();
  }
});
