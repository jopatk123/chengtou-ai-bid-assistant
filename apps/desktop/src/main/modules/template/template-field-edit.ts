import { propagateSharedGroups } from "../business/business-fill";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  TemplateChapterPreview,
  TemplateFieldKind,
  TemplateFieldPatch,
  TemplateFieldStatus,
  TemplateFillBy,
  TemplateSummary,
} from "@chengtou/contracts";
import { dropDependencies } from "../dependencies/dependency";
import { withProject } from "../../infra/db/project-transaction";
import {
  FIELD_COLUMNS,
  readFieldRows,
  writeFieldsSidecar,
  type FieldRow,
} from "./template-field-sidecar";
import { readTemplateSummaryFromDatabase } from "./template-read";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/;
const FILL_BY: readonly TemplateFillBy[] = ["ai", "manual", "rule"];
const KIND: readonly TemplateFieldKind[] = [
  "text",
  "checkbox",
  "select",
  "attachment",
  "table",
];

function fail(message: string): never {
  throw new Error(message);
}

function assertUuid(value: unknown): asserts value is string {
  if (typeof value !== "string" || !uuid.test(value)) fail("字段编号无效。");
}

function assertName(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 120)
    fail("字段名称须在 1 到 120 字之间。");
}

/** 所有编辑入口共用：模版必须存在、未确认，字段与章节必须属于当前模版。 */
function editable(db: DatabaseSync, templateId: string, fieldId: string) {
  const template = db
    .prepare("SELECT id,status FROM template WHERE id=?")
    .get(templateId) as { id: string; status: string } | undefined;
  if (!template) fail("还没有投标模板，请先导入商务底稿。");
  if (template.status === "confirmed")
    fail("字段清单已确认，请先点「重新编辑」。");
  const row = db
    .prepare(
      `SELECT ${FIELD_COLUMNS} FROM template_field WHERE id=? AND template_id=?`,
    )
    .get(fieldId, templateId) as FieldRow | undefined;
  if (!row) fail("字段不存在或已不属于当前模版。");
  return row;
}

function chapterExists(
  db: DatabaseSync,
  templateId: string,
  chapterId: string,
): boolean {
  return Boolean(
    db
      .prepare(
        "SELECT 1 FROM template_chapter WHERE template_id=? AND chapter_id=?",
      )
      .get(templateId, chapterId),
  );
}

function now(): string {
  return new Date().toISOString();
}

function summary(db: DatabaseSync): TemplateSummary {
  const value = readTemplateSummaryFromDatabase(db);
  if (!value) fail("读取字段清单失败。");
  return value;
}

/** 改名称、填写方式、类型、归属、必填与签章；签章位一律纠为人工。 */
export function updateTemplateField(
  folder: string,
  fieldId: string,
  patch: TemplateFieldPatch,
): TemplateSummary {
  assertUuid(fieldId);
  if (!patch || typeof patch !== "object") fail("修改内容无效。");
  return withProject(folder, (db) => {
    const row = editable(db, currentTemplateId(db), fieldId);
    const name = patch.name === undefined ? String(row.name) : patch.name;
    assertName(name);
    const chapterId =
      patch.chapterId === undefined ? String(row.chapter_id) : patch.chapterId;
    if (!chapterExists(db, String(row.template_id), chapterId))
      fail("归属章节不在当前模版里。");
    const fillBy = patch.fillBy ?? (row.fill_by as TemplateFillBy);
    if (!FILL_BY.includes(fillBy)) fail("填写方式无效。");
    const kind = patch.kind ?? (row.kind as TemplateFieldKind);
    if (!KIND.includes(kind)) fail("字段类型无效。");
    if (patch.required !== undefined && typeof patch.required !== "boolean")
      fail("必填只能是是或否。");
    if (patch.signature !== undefined && typeof patch.signature !== "boolean")
      fail("签章位只能是是或否。");
    const instruction =
      patch.instruction === undefined
        ? row.instruction
        : patch.instruction === null
          ? null
          : String(patch.instruction).trim() || null;
    if (instruction && String(instruction).length > 80)
      fail("填写说明不超过 80 字。");
    const signature = patch.signature ?? row.signature === 1;
    const required = patch.required ?? row.required === 1;
    // 表单提交包含未改动的值，只保护实际改判的属性，其他属性仍可采纳模型建议。
    const keys = new Set<string>(JSON.parse(String(row.manual_keys)));
    if (fillBy !== row.fill_by) keys.add("fillBy");
    if (kind !== row.kind) keys.add("kind");
    if (required !== (row.required === 1)) keys.add("required");
    if (signature !== (row.signature === 1)) keys.add("signature");
    if (instruction !== row.instruction) keys.add("instruction");
    if (name.trim() !== row.name) keys.add("name");
    const stamp = now();
    db.prepare(
      `UPDATE template_field SET name=?,chapter_id=?,fill_by=?,kind=?,signature=?,
       required=?,instruction=?,manual_keys=?,version=version+1,updated_at=? WHERE id=?`,
    ).run(
      name.trim(),
      chapterId,
      signature ? "manual" : fillBy,
      kind,
      signature ? 1 : 0,
      Number(required),
      instruction,
      JSON.stringify([...keys]),
      stamp,
      fieldId,
    );
    touch(db, stamp);
    writeFieldsSidecar(db, folder, String(row.template_id));
    return summary(db);
  });
}

/** 同名同义字段合并：沿用首个位置的值，保留全部原句及章节定位。 */
export function mergeTemplateFields(
  folder: string,
  fieldIds: string[],
  name: string,
): TemplateSummary {
  if (!Array.isArray(fieldIds) || fieldIds.length < 2)
    fail("合并至少需要两个字段。");
  for (const id of fieldIds) assertUuid(id);
  if (new Set(fieldIds).size !== fieldIds.length) fail("合并字段不能重复。");
  assertName(name);
  return withProject(folder, (db) => {
    const templateId = currentTemplateId(db);
    editable(db, templateId, fieldIds[0]);
    const found = readFieldRows(db, templateId).filter((row) =>
      fieldIds.includes(String(row.id)),
    );
    if (found.length !== fieldIds.length)
      fail("部分字段不存在或已不属于当前模版。");
    const kept = found.find((row) => row.id === fieldIds[0])!;
    if (
      found.some(
        (row) =>
          row.kind !== kept.kind ||
          row.signature === 1 ||
          row.fill_by === "manual" ||
          row.status === "na" ||
          row.status === "stale",
      )
    )
      fail("请选择相同类型、可自动回填且适用的位置。");
    const stamp = now();
    const update = db.prepare(
      `UPDATE template_field SET name=?,shared_group_key=?,version=version+1,updated_at=? WHERE id=?`,
    );
    const clear = db.prepare(
      `UPDATE template_field SET value_json=NULL,value_source=NULL,image_ids_json=NULL,unresolved_reason=NULL,status='pending' WHERE id=?`,
    );
    const groupKey = found.some((row) => row.shared_group_key)
      ? randomUUID()
      : String(kept.id);
    for (const id of fieldIds) {
      update.run(name.trim(), groupKey, stamp, id);
      if (id !== kept.id) clear.run(id);
    }
    dropDependencies(db, "template_field", fieldIds.slice(1));
    propagateSharedGroups(db, templateId, stamp, fieldIds[0]);
    touch(db, stamp);
    writeFieldsSidecar(db, folder, templateId);
    return summary(db);
  });
}

/** 一个字段拆成多个不同含义的字段；拆开后不再共用值。 */
export function splitTemplateField(
  folder: string,
  fieldId: string,
  parts: string[],
): TemplateSummary {
  assertUuid(fieldId);
  if (!Array.isArray(parts) || parts.length < 2 || parts.length > 8)
    fail("拆分需给出 2 到 8 个字段名称。");
  for (const part of parts) assertName(part);
  if (new Set(parts.map((part) => part.trim())).size !== parts.length)
    fail("拆分后的字段名称不能重复。");
  return withProject(folder, (db) => {
    const templateId = currentTemplateId(db);
    const row = editable(db, templateId, fieldId);
    const stamp = now();
    db.prepare(
      `UPDATE template_field SET name=?,shared_group_key=NULL,version=version+1,updated_at=?
       WHERE id=?`,
    ).run(parts[0].trim(), stamp, fieldId);
    const linked = row.shared_group_key
      ? readFieldRows(db, templateId).filter(
          (other) => other.shared_group_key === row.shared_group_key,
        )
      : [];
    if (linked.length) {
      // 两个位置可直接分别命名；大组按所选位置与剩余位置拆为两组。
      if (parts.length !== 2)
        fail("共用位置拆分时请分别填写当前位置和其余位置的名称。");
      db.prepare(
        "UPDATE template_field SET name=?,shared_group_key=?,version=version+1,updated_at=? WHERE template_id=? AND shared_group_key=?",
      ).run(
        parts[1].trim(),
        linked.length === 1 ? null : row.shared_group_key,
        stamp,
        templateId,
        row.shared_group_key,
      );
    } else {
      const insert = db.prepare(
        `INSERT INTO template_field
       (id,template_id,chapter_id,name,subject,fill_by,kind,signature,required,
        instruction,context,options_json,status,version,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'pending',1,?)`,
      );
      for (const part of parts.slice(1))
        insert.run(
          randomUUID(),
          templateId,
          row.chapter_id,
          part.trim(),
          row.subject,
          row.fill_by,
          row.kind,
          row.signature,
          row.required,
          row.instruction,
          row.context,
          row.options_json,
          stamp,
        );
    }
    touch(db, stamp);
    writeFieldsSidecar(db, folder, templateId);
    return summary(db);
  });
}

/** 标记不适用须给理由；传 null 表示撤销不适用。 */
export function setTemplateFieldNa(
  folder: string,
  fieldId: string | string[],
  reason: string | null,
): TemplateSummary {
  const ids = Array.isArray(fieldId) ? [...new Set(fieldId)] : [fieldId];
  if (!ids.length) fail("请选择至少一个位置。");
  for (const id of ids) assertUuid(id);
  if (reason !== null) {
    if (typeof reason !== "string" || !reason.trim() || reason.length > 200)
      fail("不适用理由须在 1 到 200 字之间。");
  }
  return withProject(folder, (db) => {
    const templateId = currentTemplateId(db);
    for (const id of ids) editable(db, templateId, id);
    const stamp = now();
    const update = db.prepare(
      `UPDATE template_field SET status=?,na_reason=?,value_json=NULL,value_source=NULL,image_ids_json=NULL,unresolved_reason=NULL,version=version+1,updated_at=?
       WHERE id=?`,
    );
    for (const id of ids)
      update.run(
        reason === null ? "pending" : "na",
        reason?.trim() ?? null,
        stamp,
        id,
      );
    dropDependencies(db, "template_field", ids);
    touch(db, stamp);
    writeFieldsSidecar(db, folder, templateId);
    return summary(db);
  });
}

/** 确认后进入回填；未确认不能回填（FR-TPL-09）。 */
export function confirmTemplate(folder: string): TemplateSummary {
  return withProject(folder, (db) => {
    const templateId = currentTemplateId(db);
    const existing = db
      .prepare("SELECT status FROM template WHERE id=?")
      .get(templateId) as { status: string } | undefined;
    if (!existing) fail("还没有投标模板，请先导入商务底稿。");
    if (existing.status === "confirmed") fail("字段清单已经确认过了。");
    const fields = readFieldRows(db, templateId);
    if (!fields.length) fail("还没有字段候选，请先扫描字段。");
    if (!fields.some((row) => row.status !== "na"))
      fail("所有字段都标成了不适用，请至少保留一个字段。");
    const stamp = now();
    db.prepare("UPDATE template SET status='confirmed' WHERE id=?").run(
      templateId,
    );
    db.prepare(
      "UPDATE step_state SET status='completed' WHERE step_key='template'",
    ).run();
    touch(db, stamp);
    return summary(db);
  });
}

/** 撤销确认回到可编辑状态，不删任何数据。 */
export function reopenTemplate(folder: string): TemplateSummary {
  return withProject(folder, (db) => {
    const templateId = currentTemplateId(db);
    const existing = db
      .prepare("SELECT status FROM template WHERE id=?")
      .get(templateId) as { status: string } | undefined;
    if (!existing) fail("还没有投标模板，请先导入商务底稿。");
    const stamp = now();
    db.prepare("UPDATE template SET status='review' WHERE id=?").run(
      templateId,
    );
    db.prepare(
      "UPDATE step_state SET status='in_progress' WHERE step_key='template'",
    ).run();
    touch(db, stamp);
    return summary(db);
  });
}

/** 预览每个字段导出后的样子；只显示占位与处理状态，不伪造值。 */
export function previewTemplateChapter(
  folder: string,
  chapterId: string,
): TemplateChapterPreview {
  return withProject(folder, (db) => {
    const templateId = currentTemplateId(db);
    if (!templateId) return { status: "template_required" } as const;
    const chapter = db
      .prepare(
        "SELECT chapter_id,title FROM template_chapter WHERE template_id=? AND chapter_id=?",
      )
      .get(templateId, chapterId) as
      { chapter_id: string; title: string } | undefined;
    if (!chapter) return { status: "chapter_required" } as const;
    const lines = readFieldRows(db, templateId)
      .filter((row) => row.chapter_id === chapterId)
      .map((row) => ({
        fieldId: String(row.id),
        name: String(row.name),
        fillBy: row.fill_by as TemplateFillBy,
        kind: row.kind as TemplateFieldKind,
        status: String(row.status) as TemplateFieldStatus,
        text: previewText(row),
      }));
    return {
      status: "ready",
      chapterId: chapter.chapter_id,
      title: chapter.title,
      lines,
    } as const;
  });
}

function previewText(row: FieldRow): string {
  const name = String(row.name);
  if (row.status === "na")
    return `${name}：不适用（${String(row.na_reason ?? "未说明原因")}）`;
  if (row.status === "unresolved")
    return `${name}：【待填写 · ${String(row.unresolved_reason ?? "无法确定")}】`;
  if (row.signature === 1) return `${name}：（签章位，由人工在原位留白）`;
  if (row.value_json) {
    const raw = String(row.value_json);
    let value = raw;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "string") value = parsed;
    } catch {
      // 非空值不是 JSON 字符串时原样展示，不伪造内容。
    }
    return `${name}：${value}`;
  }
  if (row.kind === "attachment") return `${name}：【待附证件图片】`;
  if (row.kind === "checkbox" || row.kind === "select")
    return `${name}：【待选择】`;
  if (row.fill_by === "rule") return `${name}：【按规则计算】`;
  if (row.fill_by === "manual") return `${name}：【由人工填写】`;
  return `${name}：【待填写 · AI 出候选】`;
}

function currentTemplateId(db: DatabaseSync): string {
  return String(
    (
      db
        .prepare("SELECT id FROM template ORDER BY version DESC LIMIT 1")
        .get() as { id: string } | undefined
    )?.id ?? "",
  );
}

function touch(db: DatabaseSync, stamp: string): void {
  db.prepare("UPDATE project SET updated_at=?").run(stamp);
}
