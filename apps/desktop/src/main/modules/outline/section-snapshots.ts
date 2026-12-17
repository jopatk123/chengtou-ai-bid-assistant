import type { DatabaseSync, SQLOutputValue } from "node:sqlite";
import type { SuboutlineSnapshot } from "@chengtou/contracts";
export function snapshot(
  row: Record<string, SQLOutputValue>,
): SuboutlineSnapshot {
  return {
    id: String(row.id),
    rootId: String(row.root_id),
    outlineConfirmationId: String(row.outline_confirmation_id),
    savedAt: String(row.saved_at),
    nodes: JSON.parse(String(row.nodes_json)) as SuboutlineSnapshot["nodes"],
  };
}

export function latestSuboutlines(
  db: DatabaseSync,
): Map<string, SuboutlineSnapshot> {
  const rows = db
    .prepare(
      `SELECT s.* FROM suboutline_confirmation s
     JOIN (SELECT root_id,max(sequence) AS sequence FROM suboutline_confirmation GROUP BY root_id) l
     ON s.sequence=l.sequence`,
    )
    .all();
  return new Map(rows.map((row) => [String(row.root_id), snapshot(row)]));
}
