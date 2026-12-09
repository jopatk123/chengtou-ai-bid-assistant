import type { DatabaseSync } from "node:sqlite";

export function migrateProject(db: DatabaseSync) {
  db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
  try {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === 1) {
      db.exec(`CREATE TABLE sample_task (
        id INTEGER PRIMARY KEY,
        input TEXT NOT NULL,
        input_hash TEXT UNIQUE NOT NULL,
        artifact_path TEXT UNIQUE,
        CHECK (artifact_path IS NULL OR length(artifact_path) > 0)
      );
      PRAGMA user_version=2;`);
    }
    if (version === 1 || version === 2) {
      db.exec(`CREATE TABLE source_file (
        id TEXT PRIMARY KEY, original_name TEXT NOT NULL, stored_path TEXT NOT NULL UNIQUE,
        size_bytes INTEGER NOT NULL, sha256 TEXT NOT NULL UNIQUE, imported_at TEXT NOT NULL
      ); PRAGMA user_version=3;`);
    } else if (version !== 3) {
      throw new Error("项目数据库版本不受支持");
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
