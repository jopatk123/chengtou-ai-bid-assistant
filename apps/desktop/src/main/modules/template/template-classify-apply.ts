import type { DatabaseSync } from "node:sqlite";
import type { ClassifySuggestion } from "./template-classify-material";

/**
 * 把分类建议写回字段（M2-01-03 的落库环节）。
 *
 * 只改怎么填、是否必填、要不要签章和填写说明；字段名、值、状态与出处都不动。
 * 每条都递增 `version`，下游据此判断字段定义变过。
 */
export function applyClassifySuggestions(
  db: DatabaseSync,
  suggestions: ClassifySuggestion[],
  now: string,
): number {
  const update = db.prepare(
    `UPDATE template_field
     SET fill_by=CASE WHEN signature=1 THEN 'manual' ELSE ? END,kind=?,signature=max(signature,?),required=?,instruction=?,version=version+1,updated_at=?
     WHERE id=?`,
  );
  let applied = 0;
  for (const suggestion of suggestions)
    applied += Number(
      update.run(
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
