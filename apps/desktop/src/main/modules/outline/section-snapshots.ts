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

// 恢复被重编移出的节点时沿用历史编号，已写正文仍能按原节点定位。
export function knownSections(
  db: DatabaseSync,
  saved: SuboutlineSnapshot | undefined,
  sections: import("@chengtou/contracts").SuboutlineEditNode[] | undefined,
) {
  if (!saved || !Array.isArray(sections)) return saved;
  const ids = new Set(
    saved.nodes.flatMap((n) => [n.id, ...n.children.map((c) => c.id)]),
  );
  if (
    !sections.some(
      (n) =>
        (n?.id && !ids.has(n.id)) ||
        (Array.isArray(n?.children) &&
          n.children.some((c) => c?.id && !ids.has(c.id))),
    )
  )
    return saved;
  const rows = db
    .prepare("SELECT nodes_json FROM suboutline_confirmation WHERE root_id=?")
    .all(saved.rootId);
  return {
    ...saved,
    nodes: rows.flatMap(
      (row) =>
        JSON.parse(String(row.nodes_json)) as SuboutlineSnapshot["nodes"],
    ),
  };
}
