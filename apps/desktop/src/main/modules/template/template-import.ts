import { randomUUID } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SourceBlock, TemplateSummary } from "@chengtou/contracts";
import { extractTemplateBlocks } from "../../infra/content/docx-blocks";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import {
  chaptersFromBlocks,
  matchOutlineChapter,
  PREAMBLE_TITLE,
} from "./template-chapters";
import { writeScannedFields } from "./template-field-store";
import { readTemplateSummaryFromDatabase } from "./template-read";

/** 模版文件按版本分目录保存，旧版本保留供历史快照重做。 */
export function templateVersionDir(folder: string, version: number): string {
  return join(folder, "template", `v${version}`);
}

const READ_ONLY = 0o400;

/**
 * 导入商务底稿（M2-01-08）：复制底稿、按标题切章、写边车文件与章节表。
 * 两份底稿与扫描使用同一份输入，避免解析期间原文件改动导致位置不一致。
 */
export async function importTemplateDraft(
  folder: string,
  file: string,
  source?: { id: string; automatic?: boolean },
): Promise<TemplateSummary> {
  if (!file.toLowerCase().endsWith(".docx"))
    throw new Error("只支持 .docx 格式的商务底稿。");
  let buffer: Buffer;
  try {
    buffer = readFileSync(file);
  } catch {
    throw new Error("无法读取所选文件，请确认文件仍存在且有读取权限。");
  }
  let blocks: SourceBlock[];
  try {
    blocks = await extractTemplateBlocks(buffer);
  } catch {
    throw new Error("无法读取所选文件，请确认它是未加密的 .docx 文档。");
  }
  if (!blocks.length)
    throw new Error("底稿没有可用的文字块，请换一份含正文的 .docx 文件。");

  const db = new DatabaseSync(join(folder, "project.db"));
  let published: string | undefined;
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const row = db.prepare("SELECT id,name FROM project LIMIT 1").get() as
      { id: string; name: string } | undefined;
    if (!row) throw new Error("项目记录无效");
    if (source?.automatic) {
      const existing = readTemplateSummaryFromDatabase(db);
      if (existing) {
        db.exec("COMMIT");
        return existing;
      }
    }
    const version = Number(
      (
        db
          .prepare("SELECT COALESCE(MAX(version),0)+1 AS next FROM template")
          .get() as { next: number }
      ).next,
    );
    const templateId = randomUUID();
    const target = templateVersionDir(folder, version);
    const staging = join(folder, "template", `.v${version}-${randomUUID()}`);
    const outline = readWritingOutlineFromDatabase(db);

    try {
      mkdirSync(staging, { recursive: true });
      const draft = join(staging, "draft.docx");
      const blank = join(staging, "blank.docx");
      writeFileSync(draft, buffer);
      writeFileSync(blank, buffer);
      chmodSync(draft, READ_ONLY);
      chmodSync(blank, READ_ONLY);

      const ranges = chaptersFromBlocks(blocks, row.name);
      const used = new Set<string>();
      const chapters = ranges.map((range, index) => {
        const matched = matchOutlineChapter(range.title, outline);
        // 两个章节对上同一目录节点时只保留第一个，其余按独立章节处理。
        const id = matched && !used.has(matched) ? matched : `draft:${index}`;
        used.add(id);
        return {
          id,
          title: range.title,
          inOutline: id === matched,
          startBlock: range.startBlock,
          endBlock: range.endBlock,
        };
      });

      writeFileSync(
        join(staging, "chapters.json"),
        JSON.stringify(chapters, null, 2),
      );
      writeFileSync(
        join(staging, "fields.json"),
        JSON.stringify({ fields: [] }, null, 2),
      );
      renameSync(staging, target);
      published = target;

      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO template
          (id,project_id,source_kind,source_file_id,docx_path,blank_docx_path,
           fields_json_path,chapters_json_path,version,status,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        templateId,
        row.id,
        source ? "tender" : "imported",
        source?.id ?? null,
        join("template", `v${version}`, "draft.docx"),
        join("template", `v${version}`, "blank.docx"),
        join("template", `v${version}`, "fields.json"),
        join("template", `v${version}`, "chapters.json"),
        version,
        "review",
        now,
      );
      const addChapter = db.prepare(
        `INSERT INTO template_chapter
          (template_id,chapter_id,title,auto_fill,rule_page,heading,start_block,end_block)
         VALUES (?,?,?,?,?,?,?,?)`,
      );
      for (const chapter of chapters)
        addChapter.run(
          templateId,
          chapter.id,
          chapter.title,
          // 封面与前置不自动填充正文，其余章节由回填流程处理。
          chapter.title === PREAMBLE_TITLE ? 0 : 1,
          0,
          1,
          chapter.startBlock,
          chapter.endBlock,
        );
      // 导入后立即用本地规则扫一遍字段：用户打开步骤就能看到候选，不必再点一次。
      writeScannedFields(db, folder, templateId, blocks, chapters);
      db.prepare(
        "UPDATE step_state SET status='in_progress' WHERE step_key='template'",
      ).run();
      db.prepare("UPDATE project SET updated_at=? WHERE id=?").run(now, row.id);
      db.exec("COMMIT");
    } catch (error) {
      rmSync(staging, { recursive: true, force: true });
      if (published) rmSync(published, { recursive: true, force: true });
      db.exec("ROLLBACK");
      throw error;
    }
    const summary = readTemplateSummaryFromDatabase(db);
    if (!summary) throw new Error("模版导入后无法读取摘要");
    return summary;
  } finally {
    db.close();
  }
}
