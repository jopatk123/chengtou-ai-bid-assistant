import type { DatabaseSync } from "node:sqlite";

export const LIBRARY_SCHEMA_VERSION = 6;

/** 每个版本一条 SQL，按版本号顺序执行；已执行的版本跳过。 */
const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `CREATE TABLE credential_profile (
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
    );`,
  },
  {
    version: 2,
    sql: `CREATE TABLE credential_asset (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      sha256 TEXT NOT NULL UNIQUE,
      size_bytes INTEGER NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
    CREATE TABLE credential_certificate (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      certificate_no TEXT,
      issuer TEXT,
      valid_from TEXT,
      valid_to TEXT,
      category TEXT,
      image_asset_ids_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE credential_employee (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT,
      title TEXT,
      education TEXT,
      major TEXT,
      years_experience INTEGER,
      id_card_no TEXT,
      phone TEXT,
      email TEXT,
      certificates_json TEXT NOT NULL DEFAULT '[]',
      photo_asset_id TEXT,
      bio TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE credential_performance (
      id TEXT PRIMARY KEY,
      project_name TEXT NOT NULL,
      client_name TEXT,
      amount REAL,
      signed_at TEXT,
      role TEXT,
      description TEXT,
      proof_asset_ids_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );`,
  },
  {
    // 业绩的时间是完工年月，不是签订日期；列名随之更正，金额单位固定为万元。
    version: 3,
    sql: `ALTER TABLE credential_performance RENAME COLUMN signed_at TO completed_at;`,
  },
  {
    version: 4,
    sql: `CREATE TABLE style_template (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      config_json TEXT NOT NULL,
      builtin INTEGER NOT NULL DEFAULT 0,
      version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
  },
  {
    version: 5,
    sql: `CREATE TABLE knowledge_document (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      source_name TEXT NOT NULL,
      source_path TEXT NOT NULL,
      source_sha256 TEXT NOT NULL UNIQUE,
      version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
      chunk_count INTEGER NOT NULL DEFAULT 0 CHECK (chunk_count >= 0),
      status TEXT NOT NULL CHECK (status IN ('indexing','ready','failed')),
      error TEXT,
      imported_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE knowledge_chunk (
      document_id TEXT NOT NULL REFERENCES knowledge_document(id) ON DELETE CASCADE,
      version INTEGER NOT NULL CHECK (version > 0),
      ordinal INTEGER NOT NULL CHECK (ordinal > 0),
      heading TEXT,
      heading_level INTEGER,
      text TEXT NOT NULL,
      location TEXT NOT NULL,
      PRIMARY KEY (document_id, version, ordinal)
    );
    CREATE VIRTUAL TABLE knowledge_fts USING fts5(
      document_id UNINDEXED,
      version UNINDEXED,
      ordinal UNINDEXED,
      title,
      heading,
      text,
      tokenize='trigram'
    );`,
  },
  {
    version: 6,
    // V5 的文本位置从 0 开始；DOCX 段号已经从 1 开始，无需迁移。
    sql: `UPDATE knowledge_chunk SET location =
      '第 ' || (CAST(substr(location,3) AS INTEGER) + 1) ||
      CASE WHEN instr(location,'–') > 0 THEN
        '–' || (CAST(substr(location,instr(location,'–')+1) AS INTEGER) + 1)
      ELSE '' END || ' 行'
      WHERE location GLOB '第 [0-9]* 行';`,
  },
];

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
    for (const migration of MIGRATIONS) {
      if (version >= migration.version) continue;
      db.exec(migration.sql);
    }
    db.prepare(
      `INSERT INTO library_meta (key, value) VALUES ('schema_version', ?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
    ).run(String(LIBRARY_SCHEMA_VERSION));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
