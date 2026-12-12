import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  lstatSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DraftExportStyle } from "@chengtou/contracts";
import { buildTechnicalDraftDocx } from "./draft-docx";
import { assembleDraftSnapshot } from "./draft-snapshot";
import { snapshotImageReader } from "./modules/writing/export-assets";

/**
 * 单节 Word 预览（M1-07-07）：只把这一节的已采用正文按当前样式排成 DOCX。
 * 与正式导出用同一个写入器，所以样张与导出件的版式一致。
 * 预览不冻结快照、不写导出记录，也不改任何项目数据。
 */
export type SectionWordPreview =
  | { status: "evidence_required" | "chapter_excluded" }
  | { status: "no_body" }
  | { status: "ready"; fileName: string; contents: Buffer };

export async function buildSectionWordPreview(
  folder: string,
  chapterId: string,
  style: DraftExportStyle | null = null,
): Promise<SectionWordPreview> {
  if (!chapterId) return { status: "chapter_excluded" };
  const assembled = (() => {
    const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
    try {
      db.exec("BEGIN");
      return assembleDraftSnapshot(db, folder, style, chapterId);
    } finally {
      db.close();
    }
  })();
  if (assembled.status !== "ready") return { status: "evidence_required" };
  const { snapshot } = assembled;
  const [chapter] = snapshot.chapters;
  if (!chapter) return { status: "chapter_excluded" };
  if (chapter.status === "missing") return { status: "no_body" };
  const contents = await buildTechnicalDraftDocx(
    snapshot,
    snapshotImageReader(folder, snapshot),
  );
  return {
    status: "ready",
    fileName: chapterFileName(chapter.title),
    contents,
  };
}

/**
 * 把预览写到项目的 `previews` 目录并返回路径：同一节反复预览共用一个文件，
 * 不进入导出记录，也不参与快照重导。
 */
export function writeSectionWordPreview(
  folder: string,
  chapterId: string,
  contents: Buffer,
): string {
  if (!chapterId || chapterId.length > 512) throw new Error("章节编号无效。");
  const directory = join(folder, "previews");
  mkdirSync(directory, { recursive: true });
  if (!lstatSync(directory).isDirectory()) throw new Error("预览目录无效。");
  // 章节编号可能是原文定位拼出来的长串，文件名只取它的摘要。
  const name = createHash("sha256")
    .update(chapterId)
    .digest("hex")
    .slice(0, 16);
  const path = join(directory, name + ".docx");
  const existing = lstatSync(path, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw new Error("预览文件无效。");
  const temporary = join(directory, randomUUID() + ".tmp");
  try {
    writeFileSync(temporary, contents, { mode: 0o600, flag: "wx" });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return path;
}

/** 预览文件名只保留可读标题，去掉文件系统不接受或会误判的字符。 */
function chapterFileName(title: string): string {
  const safe = title
    .replaceAll(/[\\/:*?"<>|\r\n\t]/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  return (safe || "小节") + "-预览.docx";
}
