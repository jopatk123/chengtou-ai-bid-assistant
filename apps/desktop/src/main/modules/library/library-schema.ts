import type { DatabaseSync } from "node:sqlite";

export const LIBRARY_SCHEMA_VERSION = 1;

/**
 * 资料库与项目库分离，版本记在 `library_meta`（架构 §7.4）。
 * 每次打开都升级到当前版本；版本号不可读或比本程序新时拒绝打开，不做降级。
 */
export function migrateLibrary(db: DatabaseSync) {
  db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS library_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`);
    const stored = db
      .prepare("SELECT value FROM library_meta WHERE key='schema_version'")
      .get()?.value;
    const version = stored === undefined ? 0 : Number(stored);
    if (
      !Number.isInteger(version) ||
      version < 0 ||
      version > LIBRARY_SCHEMA_VERSION
    )
      throw new Error("资料库版本不受支持");
    if (version < 1) {
      db.exec(`CREATE TABLE credential_profile (
        id TEXT PRIMARY KEY,
        company_name TEXT NOT NULL,
        credit_code TEXT,
        legal_representative TEXT,
        address TEXT,
        contact_person TEXT,
        contact_phone TEXT,
        email TEXT,
        bank_name TEXT,
        bank_account TEXT,
        extra_json TEXT,
        updated_at TEXT NOT NULL
      );
      INSERT INTO library_meta (key, value) VALUES ('schema_version', '1')
        ON CONFLICT(key) DO UPDATE SET value='1';`);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
