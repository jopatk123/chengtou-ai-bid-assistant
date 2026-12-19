import { applicabilityEvidence, chapterExemption } from "@chengtou/contracts";
import type { DatabaseSync } from "node:sqlite";
import type { FieldRow } from "../template/template-field-sidecar";
import { singleLot, tenderBlocks } from "./tender-forms";
import { staleOwners } from "../dependencies/dependency";

// 每次重算，不把项目范围变更前的结论固化成用户选择。
export function conditionalFields(
  db: DatabaseSync,
  id: string,
  rows: FieldRow[],
): FieldRow[] {
  const blocks = tenderBlocks(db, id);
  if (!singleLot(blocks)) return rows;
  const evidence = applicabilityEvidence([
    { name: "招标文件", role: "tender", blocks },
  ]);
  const stale = new Set(staleOwners(db, "template_field"));
  const reasons = new Map<string, string>();
  for (const chapter of db
    .prepare(
      "SELECT chapter_id,title FROM template_chapter WHERE template_id=?",
    )
    .all(id)) {
    const key = String(chapter.chapter_id);
    const basis = chapterExemption(String(chapter.title), evidence);
    if (!basis) continue;
    const own = rows.filter((r) => r.chapter_id === key);
    if (
      own.some(
        (r) =>
          r.status === "na" ||
          r.status === "stale" ||
          r.value_source === "user" ||
          stale.has(String(r.id)) ||
          String(r.manual_keys).includes("applicability"),
      )
    )
      continue;
    reasons.set(key, basis.quote);
  }
  return rows.map((r) => {
    const reason = reasons.get(String(r.chapter_id));
    return reason
      ? {
          ...r,
          status: "na",
          na_reason: reason,
          chapter_exempt: 1,
          value_json: null,
          value_source: null,
          image_ids_json: null,
          unresolved_reason: null,
        }
      : r;
  });
}
