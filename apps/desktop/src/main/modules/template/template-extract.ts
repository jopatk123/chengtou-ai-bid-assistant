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
  TemplateSourceChoice,
} from "@chengtou/contracts";
import { extractBlocks } from "../../infra/content/docx-blocks";
import { findBidFormatRange, sliceDocxByBlocks } from "./template-docx-slice";
import { importTemplateDraft } from "./template-import";

/** 项目内可用的招标 DOCX 原件路径（相对项目文件夹）。 */
function listTenderDocx(folder: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    const rows = db
      .prepare(
        `SELECT id,original_name,stored_path FROM source_file
         WHERE removed_at IS NULL
           AND lower(stored_path) LIKE '%.docx'
         ORDER BY imported_at DESC`,
      )
      .all() as { id: string; original_name: string; stored_path: string }[];
    return rows;
  } finally {
    db.close();
  }
}

/** 仅唯一匹配时自动导入，多份原件有格式章时展示原文开头供选择。 */
export async function extractTemplateFromTender(
  folder: string,
  options?: { automatic?: boolean; sourceId?: string },
): Promise<ImportTemplateResult> {
  const files = listTenderDocx(folder).filter(
    (f) => !options?.sourceId || f.id === options.sourceId,
  );
  if (!files.length)
    return {
      status: "invalid",
      message: "没有可用的 Word 原件，请导入独立的 DOCX 商务底稿。",
    };
  const choices: TemplateSourceChoice[] = [];
  let error = "未找到投标文件格式章，请导入独立底稿。";
  for (const file of files) {
    try {
      const blocks = await extractBlocks(
        readFileSync(join(folder, file.stored_path)),
      );
      const range = findBidFormatRange(blocks);
      if (!range) continue;
      choices.push({
        id: file.id,
        name: file.original_name,
        title: range.title,
        preview: blocks
          .slice(
            range.startBlock + 1,
            Math.min(range.startBlock + 5, range.endBlock),
          )
          .map((b) => b.text)
          .join(" ")
          .slice(0, 120),
      });
    } catch {
      error = "部分 Word 原件无法读取，请检查文件或导入独立底稿。";
    }
  }
  if (!choices.length) return { status: "invalid", message: error };
  if (choices.length > 1) return { status: "choose", choices };
  const file = files.find((f) => f.id === choices[0].id)!;
  try {
    const template = await extractTemplateFromDocxFile(
      folder,
      join(folder, file.stored_path),
      { id: file.id, automatic: options?.automatic },
    );
    return { status: "imported", template };
  } catch (cause) {
    return {
      status: "invalid",
      message: cause instanceof Error ? cause.message : "抽章失败，请重试。",
    };
  }
}
/** 测试与脚本入口：直接从本机 DOCX 抽章后导入指定项目。 */
export async function extractTemplateFromDocxFile(
  folder: string,
  file: string,
  source?: { id: string; automatic?: boolean },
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
    return await importTemplateDraft(folder, draftPath, source);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
