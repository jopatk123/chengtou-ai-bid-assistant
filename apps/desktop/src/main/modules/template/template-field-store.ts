import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SourceBlock, TemplateSummary } from "@chengtou/contracts";
import { extractBlocks } from "../../infra/content/docx-blocks";
import { scanTemplateFields } from "./template-scan";
import {
  readTemplateSummaryFromDatabase,
  templateDraftPath,
} from "./template-read";

/**
 * 用本地规则重新生成字段清单（M2-01-02）：先清掉旧候选，再按当前底稿与章节写回。
 * 已人工编辑过的字段会在 M2-01-05 的编辑入口落地后改为按定义迁移，这里尚不存在人工值。
 */
export function writeScannedFields(
  db: DatabaseSync,
  folder: string,
  templateId: string,
  blocks: SourceBlock[],
  chapters: { id: string; startBlock: number; endBlock: number }[],
): number {
  const candidates = scanTemplateFields(blocks, chapters);
  const now = new Date().toISOString();
  db.prepare("DELETE FROM template_field WHERE template_id=?").run(templateId);
  const insert = db.prepare(
    `INSERT INTO template_field
      (id,template_id,chapter_id,name,subject,fill_by,kind,signature,required,
       instruction,context,options_json,status,version,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  for (const candidate of candidates)
    insert.run(
      randomUUID(),
      templateId,
      candidate.chapterId,
      candidate.name,
      candidate.subject,
      candidate.fillBy,
      candidate.kind,
      candidate.signature ? 1 : 0,
      0,
      null,
      candidate.context,
      candidate.options ? JSON.stringify(candidate.options) : null,
      "pending",
      1,
      now,
    );

  const row = db
    .prepare("SELECT fields_json_path FROM template WHERE id=?")
    .get(templateId) as { fields_json_path: string } | undefined;
  if (row?.fields_json_path)
    writeFileSync(
      join(folder, row.fields_json_path),
      JSON.stringify({ fields: candidates }, null, 2),
    );
  return candidates.length;
}

/** 重新扫描当前版本的底稿。底稿与章节都从库里取，不信任上一次扫描的结果。 */
export async function rescanTemplateFields(
  folder: string,
): Promise<TemplateSummary> {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    const before = readTemplateSummaryFromDatabase(db);
    if (!before) throw new Error("还没有投标模版，请先导入商务底稿。");
    const blocks = await extractBlocks(
      readFileSync(templateDraftPath(folder, before.version)),
    );
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    try {
      writeScannedFields(db, folder, before.id, blocks, before.chapters);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    const after = readTemplateSummaryFromDatabase(db);
    if (!after) throw new Error("扫描后无法读取模版摘要");
    return after;
  } finally {
    db.close();
  }
}
