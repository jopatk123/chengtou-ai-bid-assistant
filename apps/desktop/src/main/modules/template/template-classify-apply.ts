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
): number {
  const update = db.prepare(
    `UPDATE template_field
     SET name=CASE WHEN name LIKE '待识别·%' THEN coalesce(?,name) ELSE name END,
       fill_by=CASE WHEN signature=1 OR (name LIKE '待识别·%' AND ? IS NULL) THEN 'manual' ELSE ? END,kind=?,signature=max(signature,?),required=?,instruction=?,version=version+1,updated_at=?
     WHERE id=?`,
  );
  let applied = 0;
  for (const suggestion of suggestions)
    applied += Number(
      update.run(
        suggestion.discoveredName ?? null,
        suggestion.discoveredName ?? null,
        suggestion.fillBy,
        suggestion.kind,
        suggestion.signature ? 1 : 0,
        suggestion.required ? 1 : 0,
        suggestion.instruction ?? null,
        now,
        suggestion.fieldId,
      ).changes,
    );
  return applied;
}
