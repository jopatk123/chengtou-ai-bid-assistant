/**
 * 从招标 Word 原件抽出「投标文件格式」章，再走既有底稿导入路径（M2-01-01 本地实现）。
 *
 * 不依赖助手 `extract-chapters`：块号与 mammoth/`extractBlocks` 对齐后外科式切 XML，
 * 保留原样式与仍被引用的图片。抽出结果当作导入底稿写入 `template/vN/`。
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type {
  ImportTemplateResult,
  TemplateSummary,
} from "@chengtou/contracts";
import { extractBlocks } from "../../infra/content/docx-blocks";
import { findBidFormatRange, sliceDocxByBlocks } from "./template-docx-slice";
import { importTemplateDraft } from "./template-import";

/** 项目内可用的招标 DOCX 原件路径（相对项目文件夹）。 */
export function listTenderDocx(folder: string): string[] {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT stored_path FROM source_file
         WHERE removed_at IS NULL
           AND lower(stored_path) LIKE '%.docx'
         ORDER BY imported_at DESC`,
      )
      .all() as { stored_path: string }[];
    return rows.map((row) => row.stored_path);
  } finally {
    db.close();
  }
}

/**
 * 从项目已导入的招标 DOCX 抽出投标文件格式章并建成模版。
 * 多份 DOCX 时取最近导入且能认出格式章的一份。
 */
export async function extractTemplateFromTender(
  folder: string,
): Promise<ImportTemplateResult> {
  const candidates = listTenderDocx(folder);
  if (!candidates.length)
    return {
      status: "invalid",
      message: "项目里还没有 Word 招标原件，请先导入 .docx 招标文件。",
    };

  let lastError = "未找到「投标文件格式」章节。";
  for (const relative of candidates) {
    const absolute = join(folder, relative);
    try {
      const buffer = readFileSync(absolute);
      const blocks = await extractBlocks(buffer);
      const range = findBidFormatRange(blocks);
      if (!range) {
        lastError = `「${relative}」里没有识别到「投标文件格式」章节。`;
        continue;
      }
      const sliced = await sliceDocxByBlocks(
        buffer,
        range.startBlock,
        range.endBlock,
      );
      const staging = join(folder, "template", `.extract-${randomUUID()}`);
      mkdirSync(staging, { recursive: true });
      const draftPath = join(staging, "format-draft.docx");
      try {
        writeFileSync(draftPath, sliced);
        const template = await importTemplateDraft(folder, draftPath);
        return { status: "imported", template };
      } finally {
        rmSync(staging, { recursive: true, force: true });
      }
    } catch (error) {
      lastError =
        error instanceof Error ? error.message : "抽章失败，请换一份原件重试。";
    }
  }
  return { status: "invalid", message: lastError };
}

/** 测试与脚本入口：直接从本机 DOCX 抽章后导入指定项目。 */
export async function extractTemplateFromDocxFile(
  folder: string,
  file: string,
): Promise<TemplateSummary> {
  const buffer = readFileSync(file);
  const blocks = await extractBlocks(buffer);
  const range = findBidFormatRange(blocks);
  if (!range) throw new Error("所选文件里没有识别到「投标文件格式」章节。");
  const sliced = await sliceDocxByBlocks(
    buffer,
    range.startBlock,
    range.endBlock,
  );
  const staging = join(folder, "template", `.extract-${randomUUID()}`);
  mkdirSync(staging, { recursive: true });
  const draftPath = join(staging, "format-draft.docx");
  try {
    writeFileSync(draftPath, sliced);
    return await importTemplateDraft(folder, draftPath);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
