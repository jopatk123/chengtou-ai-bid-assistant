import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const cleanups = new WeakMap<DatabaseSync, Array<() => void>>();

/** 只有提交成功后才能清理外部文件。数据库回滚时丢弃这一批操作。 */
export function afterProjectCommit(db: DatabaseSync, cleanup: () => void) {
  const pending = cleanups.get(db);
  if (!pending) throw new Error("资源清理须使用项目事务。");
  pending.push(cleanup);
}

/** Run one immediate transaction against a project database and close it. */
export function withProject<T>(
  folder: string,
  use: (db: DatabaseSync) => T,
): T {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const pending: Array<() => void> = [];
    cleanups.set(db, pending);
    const result = use(db);
    db.exec("COMMIT");
    for (const cleanup of pending) {
      try {
        cleanup();
      } catch {
        // 数据已经提交，清理失败只会留下多余文件，不能误报为保存失败。
        console.warn("项目已保存，旧文件未能清理。");
      }
    }
    return result;
  } finally {
    cleanups.delete(db);
    db.close();
  }
}
