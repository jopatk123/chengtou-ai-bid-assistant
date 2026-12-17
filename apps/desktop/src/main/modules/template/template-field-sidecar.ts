import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

/** 字段行的完整列集；编辑、重扫与边车同步共用一份定义。 */
export const FIELD_COLUMNS = `id,template_id,chapter_id,name,subject,shared_group_key,fill_by,kind,
  signature,required,instruction,context,options_json,status,value_json,value_source,
  image_ids_json,unresolved_reason,na_reason,version,updated_at,manual_keys`;

export type FieldRow = Record<string, string | number | null>;

export function readFieldRows(
  db: DatabaseSync,
  templateId: string,
): FieldRow[] {
  return db
    .prepare(
      `SELECT ${FIELD_COLUMNS} FROM template_field WHERE template_id=? ORDER BY rowid`,
    )
    .all(templateId) as FieldRow[];
}

/** 边车文件与库里同一份定义同步；只在事务内调用，回滚时不会写成另一套。 */
export function writeFieldsSidecar(
  db: DatabaseSync,
  folder: string,
  templateId: string,
): void {
  const path = (
    db
      .prepare("SELECT fields_json_path FROM template WHERE id=?")
      .get(templateId) as { fields_json_path: string } | undefined
  )?.fields_json_path;
  if (!path) return;
  const fields = readFieldRows(db, templateId).map((row) => ({
    chapterId: row.chapter_id,
    name: row.name,
    subject: row.subject,
    fillBy: row.fill_by,
    kind: row.kind,
    signature: row.signature === 1,
    required: row.required === 1,
    ...(row.instruction ? { instruction: row.instruction } : {}),
    ...(row.context ? { context: row.context } : {}),
    ...(row.options_json
      ? { options: JSON.parse(String(row.options_json)) }
      : {}),
    ...(row.manual_keys && row.manual_keys !== "[]"
      ? { manualKeys: JSON.parse(String(row.manual_keys)) }
      : {}),
    ...(row.shared_group_key ? { sharedGroupKey: row.shared_group_key } : {}),
    status: row.status,
    ...(row.na_reason ? { naReason: row.na_reason } : {}),
  }));
  writeFileSync(join(folder, path), JSON.stringify({ fields }, null, 2));
}
