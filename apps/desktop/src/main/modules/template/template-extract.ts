import { headingCandidates } from "./template-locate";
/**
 * 从招标原件抽出「投标文件格式」章，再走既有底稿导入路径（M2-01-01 本地实现）。
 *
 * Word 原件：块号与 mammoth/`extractBlocks` 对齐后外科式切 XML，保留原样式。
 * 施工招标只有 PDF 时：按福建省 2022 年版第八章生成可回填空白底稿，不把 PDF 文字层当成可盖章格式。
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  detectTenderKind,
  type ImportTemplateResult,
  type TemplateExtractOptions,
  type SourceBlock,
  type TemplateSummary,
  type TemplateSourceChoice,
} from "@chengtou/contracts";
import { extractBlocks } from "../../infra/content/docx-blocks";
import { listSources } from "../ingest/project-sources";
import {
  chapterRangeAt,
  findBidFormatRanges,
  findBidFormatRange,
  sliceDocxByBlocks,
} from "./template-docx-slice";
import {
  buildConstructionFormatDocx,
  CONSTRUCTION_FORMAT_NOTICE,
} from "./construction-format-docx";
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
  options?: TemplateExtractOptions,
  locate?: (blocks: SourceBlock[]) => Promise<number | null>,
): Promise<ImportTemplateResult> {
  const files = listTenderDocx(folder).filter(
    (f) => !options?.sourceId || f.id === options.sourceId,
  );
  if (!files.length) {
    const reconstructed = await reconstructConstructionFormat(folder, options);
    if (reconstructed) return reconstructed;
    return {
      status: "invalid",
      message:
        "没有可用的 Word 原件。施工招标可先用系统按第八章生成底稿，服务标请导入独立的 DOCX 商务底稿。",
    };
  }
  const choices: TemplateSourceChoice[] = [];
  let selected:
    { buffer: Buffer; range: ReturnType<typeof chapterRangeAt> } | undefined;
  let error = "未找到投标文件格式章，请导入独立底稿。";
  for (const file of files) {
    try {
      const buffer = readFileSync(join(folder, file.stored_path));
      const blocks = await extractBlocks(buffer);
      let ranges = findBidFormatRanges(blocks);
      const start = options?.startBlock;
      if (start !== undefined) {
        ranges = ranges.filter((r) => r.startBlock === start);
        if (
          !ranges.length &&
          headingCandidates(blocks).some((h) => h.index === start)
        )
          ranges = [chapterRangeAt(blocks, start)];
      } else if (!ranges.length && locate) {
        const index = await locate(blocks);
        if (index !== null) ranges = [chapterRangeAt(blocks, index)];
      }
      for (const range of ranges) {
        if (range.endBlock <= range.startBlock + 1) continue;
        selected = { buffer, range };
        choices.push({
          id: file.id,
          name: file.original_name,
          title: range.title,
          startBlock: range.startBlock,
          lastLine: blocks[range.endBlock - 1].text.slice(-60),
          preview: blocks
            .slice(
              range.startBlock + 1,
              Math.min(range.startBlock + 5, range.endBlock),
            )
            .map((b) => b.text)
            .join(" ")
            .slice(0, 120),
        });
      }
    } catch (cause) {
      if (locate && cause instanceof Error) {
        error = cause.message;
        continue;
      }
      error = "部分 Word 原件无法读取，请检查文件或导入独立底稿。";
    }
  }
  if (!selected) {
    const reconstructed = await reconstructConstructionFormat(folder, options);
    if (reconstructed) return reconstructed;
    return { status: "invalid", message: error, canLocate: true };
  }
  if (choices.length > 1 || locate) return { status: "choose", choices };
  const file = files.find((f) => f.id === choices[0].id)!;
  try {
    const template = await importRange(
      folder,
      selected.buffer,
      selected.range,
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

/** 施工招标 PDF 抽不出 Word 格式章时，按第八章生成可回填底稿。 */
async function reconstructConstructionFormat(
  folder: string,
  options?: TemplateExtractOptions,
): Promise<ImportTemplateResult | undefined> {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  let prepared: { sourceId: string; found: boolean } | undefined;
  try {
    const sources = listSources(db).filter(
      (file) =>
        file.role === "tender" &&
        file.status === "converted" &&
        (!options?.sourceId || file.id === options.sourceId),
    );
    const texts = sources.flatMap((file) =>
      file.blocks.map((block) => block.text),
    );
    if (!sources.length || detectTenderKind(texts) !== "construction") return;
    prepared = {
      sourceId: sources[0].id,
      found: sources.some((file) => findBidFormatRange(file.blocks)),
    };
  } finally {
    db.close();
  }
  if (!prepared) return;
  const { sourceId, found } = prepared;
  const staging = join(folder, "template", `.extract-${randomUUID()}`);
  mkdirSync(staging, { recursive: true });
  const draftPath = join(staging, "format-draft.docx");
  try {
    writeFileSync(draftPath, await buildConstructionFormatDocx());
    const template = await importTemplateDraft(folder, draftPath, {
      id: sourceId,
      automatic: options?.automatic,
    });
    return {
      status: "imported",
      template,
      reconstructed: true,
      notice: found
        ? CONSTRUCTION_FORMAT_NOTICE
        : CONSTRUCTION_FORMAT_NOTICE +
          "原文未定位到格式章标题，底稿仍按标准施工招标第八章生成。",
    };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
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
  return importRange(folder, buffer, range);
}
async function importRange(
  folder: string,
  buffer: Buffer,
  range: ReturnType<typeof chapterRangeAt>,
  source?: { id: string; automatic?: boolean },
) {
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
