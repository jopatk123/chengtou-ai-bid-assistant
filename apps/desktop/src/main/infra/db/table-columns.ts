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
