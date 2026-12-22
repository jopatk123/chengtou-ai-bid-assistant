import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { addendumConflicts } from "../analysis/addendum-conflicts";
import { markSourcesChanged } from "./project-sources";

/** 只退出当前范围。历史块、已确认快照和按哈希去重的只读原件都保留。 */
export function removeSource(
  folder: string,
  sourceId: string,
  confirmed: boolean,
) {
  if (confirmed !== true) throw new Error("移除源文件前需要确认");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const now = new Date().toISOString();
    const before = addendumConflicts(db);
    const removed = db
      .prepare(
        "UPDATE source_file SET removed_at=? WHERE id=? AND removed_at IS NULL RETURNING generation",
      )
      .get(now, sourceId);
    if (!removed) throw new Error("源文件不存在或已移除");
    // 已转换文件可能是补遗或被替换的条款，原决议不能套到不同原文上。
    if (removed.generation && before.length) {
      const after = new Map(
        addendumConflicts(db).map((item) => [item.key, item]),
      );
      const clear = db.prepare(
        "DELETE FROM addendum_decision WHERE conflict_key=?",
      );
      for (const item of before) {
        const current = after.get(item.key);
        if (
          !current ||
          current.original?.fileId !== item.original?.fileId ||
          current.original?.ordinal !== item.original?.ordinal ||
          current.kind !== item.kind
        )
          clear.run(item.key);
      }
    }
    markSourcesChanged(db, now);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
