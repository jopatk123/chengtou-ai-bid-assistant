import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  SOURCE_ROLES,
  type ImportedDocx,
  type SourceBlock,
  type SourceRole,
} from "@chengtou/contracts";
import { hasTable } from "./infra/db/table-columns";

const originals = "sources/originals";
const stagingName = ".importing-docx";
const ownedName = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.docx$/;

export function listSources(db: DatabaseSync): ImportedDocx[] {
  const blocksFor = db.prepare(
    "SELECT content_json FROM source_block WHERE source_file_id=? AND generation=? ORDER BY ordinal",
  );
  return db
    .prepare(
      "SELECT id, original_name, size_bytes, imported_at, generation, conversion_error, role FROM source_file ORDER BY imported_at,id",
    )
    .all()
    .map((row) => ({
      generation: Number(row.generation),
      status: row.generation
        ? "converted"
        : row.conversion_error
          ? "failed"
          : "pending",
      error: row.conversion_error ? String(row.conversion_error) : undefined,
      blocks: blocksFor
        .all(row.id, row.generation)
        .map((block) => JSON.parse(String(block.content_json)) as SourceBlock),
      id: String(row.id),
      name: String(row.original_name),
      role: String(row.role) as SourceRole,
      sizeBytes: Number(row.size_bytes),
      importedAt: String(row.imported_at),
    }));
}

/** 源文件角色决定补遗对照读哪一份；角色变化后已锁定的工作范围须重新确认。 */
export function setSourceRole(
  folder: string,
  sourceId: string,
  role: SourceRole,
): void {
  if (!SOURCE_ROLES.includes(role)) throw new Error("源文件角色无效");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    if (!db.prepare("SELECT 1 FROM source_file WHERE id=?").get(sourceId))
      throw new Error("源文件不存在");
    const changed = db
      .prepare("UPDATE source_file SET role=? WHERE id=? AND role<>?")
      .run(role, sourceId, role);
    if (Number(changed.changes)) {
      // 角色变化后该文件的条款不再按原含义成立，旧决议一并作废。
      if (hasTable(db, "addendum_decision"))
        db.prepare(
          "DELETE FROM addendum_decision WHERE substr(conflict_key,1,?)=?",
        ).run(sourceId.length + 1, sourceId + ":");
      const now = new Date().toISOString();
      db.exec(
        "UPDATE step_state SET status=CASE WHEN status IN ('completed','stale') THEN 'stale' ELSE 'in_progress' END WHERE step_key='import'",
      );
      db.prepare("UPDATE project SET updated_at=?").run(now);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.close();
  }
}

// 恢复和发布持同一项目写锁，避免把另一次导入正在发布的文件作为遗留文件删除。
export function cleanUnpublishedSources(db: DatabaseSync, folder: string) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const known = new Set(
      db
        .prepare("SELECT stored_path FROM source_file")
        .all()
        .map((row) => row.stored_path),
    );
    for (const name of readdirSync(join(folder, originals))) {
      const relative = originals + "/" + name;
      if (
        name === stagingName ||
        (ownedName.test(name) && !known.has(relative))
      )
        rmSync(join(folder, relative), { force: true });
    }
    // 首次转换若在发布事务前退出，项目重开时只清理这一代未提交的文件。
    for (const { id } of db
      .prepare("SELECT id FROM source_file WHERE generation=0")
      .all()) {
      if (typeof id !== "string" || !ownedName.test(id + ".docx")) continue;
      const dir = join(folder, "sources/normalized", id);
      rmSync(join(dir, "1.md.tmp"), { force: true });
      rmSync(join(dir, "1.md"), { force: true });
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function importDocx(
  folder: string,
  file: string,
): Promise<{ result: "imported" | "duplicate"; sourceId: string }> {
  if (extname(file).toLowerCase() !== ".docx")
    throw new Error("请选择 DOCX 文件");
  const db = new DatabaseSync(join(folder, "project.db"));
  const staging = join(folder, originals, stagingName);
  let published: string | undefined;
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    try {
      rmSync(staging, { force: true });
      copyFileSync(file, staging);
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(staging)) hash.update(chunk);
      const sha = hash.digest("hex");
      const existing = db
        .prepare("SELECT id FROM source_file WHERE sha256=?")
        .get(sha);
      const id = existing ? String(existing.id) : randomUUID();
      if (!existing) {
        const path = originals + "/" + id + ".docx";
        const now = new Date().toISOString();
        const size = statSync(staging).size;
        chmodSync(staging, 0o400);
        renameSync(staging, join(folder, path));
        published = join(folder, path);
        db.prepare(
          "INSERT INTO source_file(id,original_name,stored_path,size_bytes,sha256,imported_at) VALUES (?,?,?,?,?,?)",
        ).run(id, basename(file), path, size, sha, now);
        db.prepare(
          "UPDATE step_state SET status=CASE WHEN status IN ('completed','stale') THEN 'stale' ELSE 'in_progress' END WHERE step_key='import'",
        ).run();
        db.prepare("UPDATE project SET updated_at=?").run(now);
      } else {
        rmSync(staging);
      }
      db.exec("COMMIT");
      return { result: existing ? "duplicate" : "imported", sourceId: id };
    } catch (error) {
      try {
        rmSync(staging, { force: true });
        if (published) rmSync(published, { force: true });
      } finally {
        db.exec("ROLLBACK");
      }
      throw error;
    }
  } finally {
    db.close();
  }
}
