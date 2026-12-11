import type { DatabaseSync } from "node:sqlite";

/** 表名只来自本仓库的固定字面量，不接受外部输入。 */
export function hasColumn(
  db: DatabaseSync,
  table: string,
  column: string,
): boolean {
  return db
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .some((row) => row.name === column);
}

/** 表名只来自本仓库的固定字面量，不接受外部输入。 */
export function hasTable(db: DatabaseSync, table: string): boolean {
  return Boolean(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
      .get(table),
  );
}
