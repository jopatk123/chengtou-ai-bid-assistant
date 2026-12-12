import { createHash } from "node:crypto";
import { mkdirSync, lstatSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  DraftExportChapter,
  DraftExportStyle,
  TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import { buildTechnicalDraftDocx } from "./draft-docx";
import { assertUniqueBlockIds } from "./infra/content/section-html-assembly";
import { validateSectionHtml } from "./infra/content/section-html";
import { readWritingOutlineFromDatabase } from "./modules/outline/writing-outline";
import {
  lockExportAssets,
  snapshotImageReader,
} from "./modules/writing/export-assets";
import { readOutlineSelectionFromDatabase } from "./outline-confirmation";
import { readServicePeriodFromDatabase } from "./project-facts";
import { readSectionDraftFromDatabase } from "./section-draft";

/**
 * 单节 Word 预览（M1-07-07）：只把这一节的已采用正文按当前样式排成 DOCX。
 * 与正式导出用同一个写入器，所以样张与导出件的版式一致。
 * 预览不冻结快照、不写导出记录，也不改任何项目数据。
 */
export type SectionWordPreview =
  | { status: "evidence_required" | "chapter_excluded" }
  | { status: "no_body" }
  | { status: "ready"; fileName: string; contents: Buffer };

/** 正文里已绑定的配图资源编号，按出现顺序。 */
function figureAssetIds(html: string): string[] {
  const checked = validateSectionHtml(html);
  if (!checked.ok) throw new Error("正文格式无效，无法读取配图引用。");
  return checked.blocks.flatMap((block) => block.figure?.assetRef ?? []);
}

export async function buildSectionWordPreview(
  folder: string,
  chapterId: string,
  style: DraftExportStyle | null = null,
): Promise<SectionWordPreview> {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const outline = readOutlineSelectionFromDatabase(db);
    if (!outline.confirmation || outline.needsReview)
      return { status: "evidence_required" };
    const period = readServicePeriodFromDatabase(db, outline);
    if (!period.confirmation || period.needsReview)
      return { status: "evidence_required" };
    const tree = readWritingOutlineFromDatabase(db, outline);
    const node = tree.find((entry) => entry.id === chapterId && entry.isLeaf);
    if (!node) return { status: "chapter_excluded" };
    const section = readSectionDraftFromDatabase(
      db,
      chapterId,
      outline,
      period,
      tree,
    );
    if (!section.adopted) return { status: "no_body" };
    const { body, candidate } = section.adopted;
    const hierarchical = tree.some(({ depth }) => depth > 1);
    const heading = {
      id: node.id,
      title: node.title,
      ...(hierarchical && { depth: node.depth, number: node.number }),
    };
    // 待复核的正文在预览里同样按占位处理，避免看着像当前有效正文。
    const chapter: DraftExportChapter = section.adoptedNeedsReview
      ? { ...heading, status: "stale" }
      : {
          ...heading,
          status: "ready",
          adoptedId: section.adopted.id,
          ...(body.origin === "manual" ? { bodyVersionId: body.id } : {}),
          paragraphs: body.paragraphs,
          source: candidate.source,
          ...(body.contentHtml !== undefined && {
            contentHtml: body.contentHtml,
          }),
        };
    const html = chapter.status === "ready" ? chapter.contentHtml : undefined;
    if (html !== undefined)
      assertUniqueBlockIds([{ id: chapter.id, title: chapter.title, html }]);
    const locked = lockExportAssets(
      folder,
      db,
      html === undefined ? [] : figureAssetIds(html),
    );
    const snapshot: TechnicalDraftSnapshot = {
      format: "technical-draft-v1",
      ...(style && { style, styleLayout: "template-v3" as const }),
      projectName: String(
        db.prepare("SELECT name FROM project").get()?.name ?? "",
      ),
      scopeVersion: outline.confirmation.snapshot.scopeVersion,
      outlineConfirmationId: outline.confirmation.id,
      factConfirmationId: period.confirmation.id,
      chapters: [chapter],
      assets: locked.assets,
      ...(locked.assets.length && { imageLayout: "inline-v1" as const }),
    };
    const contents = await buildTechnicalDraftDocx(
      snapshot,
      snapshotImageReader(folder, snapshot),
    );
    return {
      status: "ready",
      fileName: chapterFileName(node.title),
      contents,
    };
  } finally {
    db.close();
  }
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
  if (existing) unlinkSync(path);
  writeFileSync(path, contents, { mode: 0o600 });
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
