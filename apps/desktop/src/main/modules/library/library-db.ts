import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrateLibrary } from "./library-schema";

/** 打开资料库、升级到当前版本，在一次写事务内执行后关闭。 */
export function withLibrary<T>(file: string, use: (db: DatabaseSync) => T): T {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    migrateLibrary(db);
    db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const result = use(db);
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}
