import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
  migrations,
  migrateProject,
  PROJECT_SCHEMA_VERSION,
} from "../../apps/desktop/src/main/project-schema";

function freshProject(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE project (id TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE step_state (project_id TEXT NOT NULL REFERENCES project(id), step_key TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY(project_id, step_key));
    PRAGMA user_version=1;`);
  return db;
}

describe("项目库迁移链", () => {
  it("目标版本从 2 起严格递增，末条等于 PROJECT_SCHEMA_VERSION", () => {
    expect(migrations[0]?.to).toBe(2);
    for (let i = 1; i < migrations.length; i++)
      expect(migrations[i].to, `第 ${i} 条`).toBeGreaterThan(
        migrations[i - 1].to,
      );
    expect(migrations.at(-1)?.to).toBe(PROJECT_SCHEMA_VERSION);
  });

  it("每条迁移都有可读名称", () => {
    for (const step of migrations) expect(step.name).toMatch(/\S/);
  });

  it("从 v1 升到最新后，再跑一次不变", () => {
    const db = freshProject();
    migrateProject(db);
    const objects = () =>
      JSON.stringify(
        db
          .prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name")
          .all(),
      );
    const once = objects();
    migrateProject(db);
    expect(objects()).toBe(once);
    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(
      PROJECT_SCHEMA_VERSION,
    );
  });

  it("库版本高于程序时拒绝打开", () => {
    const db = freshProject();
    migrateProject(db);
    db.exec(`PRAGMA user_version=${PROJECT_SCHEMA_VERSION + 1}`);
    expect(() => migrateProject(db)).toThrow("版本不受支持");
  });

  it("迁移失败时整体回滚，不留半成品", () => {
    const db = freshProject();
    migrateProject(db);
    db.exec("DROP TABLE rule_table; PRAGMA user_version=52");
    // 让 v53 之后的某条迁移失败：v54 要重建 source_file.role 列，先把表改成不兼容结构
    db.exec(
      "DROP TABLE source_file; CREATE TABLE source_file (id TEXT PRIMARY KEY)",
    );
    expect(() => migrateProject(db)).toThrow();
    expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(52);
    expect(
      db.prepare("SELECT 1 FROM sqlite_master WHERE name='rule_table'").get(),
    ).toBeUndefined();
  });
});
