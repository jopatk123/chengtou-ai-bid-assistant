import { randomUUID } from "node:crypto";
import type { TemplateClassifyMaterial } from "@chengtou/contracts";
import type { DatabaseSync } from "node:sqlite";
import type { ClassifySuggestion } from "./template-classify-material";

/**
 * 把分类建议写回字段（M2-01-03 的落库环节）。
 *
 * 只改怎么填、是否必填、要不要签章和填写说明；仅允许为未命名空位补名，保留值、状态和出处。
 * 每条都递增 `version`，下游据此判断字段定义变过。
 */
export function applyClassifySuggestions(
  db: DatabaseSync,
  suggestions: ClassifySuggestion[],
  now: string,
  templateId: string,
  fields: TemplateClassifyMaterial["fields"],
): number {
  const previous = db.prepare(
    "SELECT name,fill_by,kind,signature,required,instruction,manual_keys FROM template_field WHERE id=? AND template_id=?",
  );
  const update = db.prepare(
    `UPDATE template_field SET name=?,fill_by=?,kind=?,signature=?,required=?,instruction=?,version=version+1,updated_at=? WHERE id=?`,
  );
  let applied = 0;
  const insert =
    db.prepare(`INSERT INTO template_field(id,template_id,chapter_id,name,subject,fill_by,kind,signature,required,instruction,context,status,version,updated_at)
    VALUES(?,?,?,?,'投标人',?,?,?,?,?,?,'pending',1,?)`);
  for (const suggestion of suggestions) {
    if (suggestion.fieldId.startsWith("probe:")) {
      const anchor = fields.find((f) => f.id === suggestion.fieldId);
      if (
        !anchor ||
        !suggestion.discoveredName ||
        (!suggestion.signature && suggestion.kind !== "attachment")
      )
        continue;
      applied += Number(
        insert.run(
          randomUUID(),
          templateId,
          anchor.chapterId,
          suggestion.discoveredName,
          suggestion.signature ? "manual" : "ai",
          suggestion.signature ? "text" : "attachment",
          Number(suggestion.signature),
          Number(suggestion.required),
          suggestion.instruction ?? null,
          anchor.context,
          now,
        ).changes,
      );
      continue;
    }
    const row = previous.get(suggestion.fieldId, templateId);
    if (!row) continue;
    const keys = new Set<string>(JSON.parse(String(row.manual_keys)));
    const unnamed = String(row.name).startsWith("待识别·") && !keys.has("name");
    const name = unnamed ? (suggestion.discoveredName ?? row.name) : row.name;
    const signature =
      row.signature === 1 || (!keys.has("signature") && suggestion.signature);
    const fillBy = signature
      ? "manual"
      : keys.has("fillBy") ||
          (unnamed && !suggestion.discoveredName) ||
          (suggestion.signature && !signature)
        ? row.fill_by
        : suggestion.fillBy;
    applied += Number(
      update.run(
        name,
        fillBy,
        keys.has("kind") ? row.kind : suggestion.kind,
        Number(signature),
        keys.has("required") ? row.required : Number(suggestion.required),
        keys.has("instruction")
          ? row.instruction
          : (suggestion.instruction ?? null),
        now,
        suggestion.fieldId,
      ).changes,
    );
  }
  return applied;
}
