import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  createReadStream,
  existsSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  SOURCE_ROLES,
  type ImportedSource,
  type SourceBlock,
  type SourceRole,
} from "@chengtou/contracts";
import { hasColumn, hasTable } from "../../infra/db/table-columns";
import {
  MAX_SOURCE_BYTES,
  OWNED_SOURCE_NAME,
  SOURCE_ERROR,
  SOURCE_STAGING_NAME,
  copyErrorMessage,
  sourceKindOf,
} from "./source-format";

const originals = "sources/originals";

export function listSources(db: DatabaseSync): ImportedSource[] {
  const active = hasColumn(db, "source_file", "removed_at")
    ? "WHERE removed_at IS NULL"
    : "";
  const blocksFor = db.prepare(
    "SELECT content_json FROM source_block WHERE source_file_id=? AND generation=? ORDER BY ordinal",
  );
  return db
    .prepare(
      `SELECT id, original_name, stored_path, size_bytes, imported_at, generation, conversion_error, role FROM source_file ${active} ORDER BY imported_at,id`,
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
      // 原件只读保存，格式以存储路径的扩展名为准；旧项目都是 docx。
      kind: sourceKindOf(String(row.stored_path)) ?? "docx",
      role: String(row.role) as SourceRole,
      sizeBytes: Number(row.size_bytes),
      importedAt: String(row.imported_at),
    }));
}

export function markSourcesChanged(db: DatabaseSync, now: string) {
  db.exec(
    "UPDATE step_state SET status=CASE WHEN status IN ('completed','stale') THEN 'stale' ELSE 'in_progress' END WHERE step_key='import'",
  );
  db.prepare("UPDATE project SET updated_at=?").run(now);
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
    if (
      !db
        .prepare("SELECT 1 FROM source_file WHERE id=? AND removed_at IS NULL")
        .get(sourceId)
    )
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
      markSourcesChanged(db, new Date().toISOString());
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
        name === SOURCE_STAGING_NAME ||
        (OWNED_SOURCE_NAME.test(name) && !known.has(relative))
      )
        rmSync(join(folder, relative), { force: true });
    }
    // 首次转换若在发布事务前退出，项目重开时只清理这一代未提交的文件。
    for (const { id, stored_path } of db
      .prepare("SELECT id, stored_path FROM source_file WHERE generation=0")
      .all()) {
      if (typeof id !== "string" || typeof stored_path !== "string") continue;
      if (!OWNED_SOURCE_NAME.test(stored_path.slice(originals.length + 1)))
        continue;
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

export function inferSourceRole(name: string): SourceRole {
  if (/澄清|答疑/.test(name)) return "clarification";
  if (/补遗|更正公告|变更公告|补充通知/.test(name)) return "addendum";
  if (/工程量清单|报价表|技术参数表|^附件|\.xlsx$/i.test(name))
    return "attachment";
  return "tender";
}

/**
 * 导入一份原件：校验格式与大小、按内容去重、只读保存到 `sources/originals/<id>.<格式>`。
 *
 * 复制失败（占用、权限、磁盘）在这里就给出可处理的提示，不把文件登记进库，
 * 避免留下一条"转换失败但原件不存在"的记录。
 */
export async function importSource(
  folder: string,
  file: string,
): Promise<{ result: "imported" | "duplicate"; sourceId: string }> {
  const kind = sourceKindOf(file);
  if (!kind) throw new Error(SOURCE_ERROR.unsupported);
  let sizeBytes: number;
  try {
    sizeBytes = statSync(file).size;
  } catch (error) {
    throw new Error(copyErrorMessage(error), { cause: error });
  }
  if (sizeBytes > MAX_SOURCE_BYTES) throw new Error(SOURCE_ERROR.tooLarge);
  const db = new DatabaseSync(join(folder, "project.db"));
  const staging = join(folder, originals, SOURCE_STAGING_NAME);
  let published: string | undefined;
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    try {
      rmSync(staging, { force: true });
      try {
        copyFileSync(file, staging);
      } catch (error) {
        throw new Error(copyErrorMessage(error), { cause: error });
      }
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(staging)) hash.update(chunk);
      const sha = hash.digest("hex");
      const existing = db
        .prepare(
          "SELECT id,removed_at,generation,stored_path FROM source_file WHERE sha256=?",
        )
        .get(sha);
      const id = existing ? String(existing.id) : randomUUID();
      const duplicate = existing && !existing.removed_at;
      if (duplicate) {
        rmSync(staging);
      } else {
        const now = new Date().toISOString();
        const path = existing?.generation
          ? String(existing.stored_path)
          : originals + "/" + id + "." + kind;
        const size = statSync(staging).size;
        if (existing && existsSync(join(folder, path))) {
          rmSync(staging);
        } else {
          chmodSync(staging, 0o400);
          renameSync(staging, join(folder, path));
          published = join(folder, path);
        }
        if (existing) {
          db.prepare(
            "UPDATE source_file SET removed_at=NULL,conversion_error=NULL,original_name=?,stored_path=?,imported_at=? WHERE id=?",
          ).run(basename(file), path, now, id);
        } else {
          db.prepare(
            "INSERT INTO source_file(id,original_name,stored_path,size_bytes,sha256,imported_at,role) VALUES (?,?,?,?,?,?,?)",
          ).run(
            id,
            basename(file),
            path,
            size,
            sha,
            now,
            inferSourceRole(basename(file)),
          );
        }
        markSourcesChanged(db, now);
      }
      db.exec("COMMIT");
      return { result: duplicate ? "duplicate" : "imported", sourceId: id };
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
