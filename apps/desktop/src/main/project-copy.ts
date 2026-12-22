import { cpSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { interruptRunningReviewRuns } from "./modules/outline/outline-review-ai-runs";
import { interruptRunningDraftRuns } from "./modules/facts/fact-draft-runs";
import { interruptRunningConsistencyRuns } from "./modules/writing/consistency-model-runs";
import { interruptRunningImageRuns } from "./modules/writing/asset-image-runs";
import { interruptRunningConflictRuns } from "./modules/ingest/conflict-model-runs";
import { recoverBatches } from "./modules/writing/section-batch-store";
import { interruptRunningModelRuns } from "./modules/writing/section-model-runs";
import { interruptRunningLengthRuns } from "./modules/writing/section-length-runs";
import { writeManifest } from "./modules/project/project-manifest";
import { migrateProject } from "./project-schema";
import { SOURCE_STAGING_NAME } from "./modules/ingest/source-format";

/** 数据库走一致性快照，助手任务目录属于原进程，都不带进副本。 */
const SKIPPED_ENTRIES = new Set([
  "project.db",
  "project.db-wal",
  "project.db-shm",
  "openxml-jobs",
]);

/** 导入和发布过程中的中间文件不带进副本，重开时按已提交记录清理。 */
function transient(relativePath: string): boolean {
  const name = relativePath.split(sep).at(-1) ?? "";
  return name === SOURCE_STAGING_NAME || name.endsWith(".tmp");
}

export function copyProjectFiles(source: string, target: string) {
  cpSync(source, target, {
    recursive: true,
    filter: (from) => {
      const relativePath = relative(source, from);
      if (!relativePath) return true;
      return (
        !SKIPPED_ENTRIES.has(relativePath.split(sep)[0]) &&
        !transient(relativePath)
      );
    },
  });
}

/**
 * 在只读连接上用 VACUUM INTO 取一致性快照，包含尚未合并的 WAL 内容。
 * node:sqlite 没有 Backup API，VACUUM INTO 同样不会改动源库。
 */
export function snapshotDatabase(source: string, target: string) {
  const db = new DatabaseSync(join(source, "project.db"), { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
}

/**
 * 把文件夹里的项目改成新编号和新名称，并让副本不再等待原进程的运行中任务。
 * 应用内复制和「作为副本打开」共用；先升级到当前数据库版本再改写。
 */
export function reassignProjectIdentity(
  folder: string,
  id: string,
  name: string,
  at: string,
) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    migrateProject(db);
    // 改主键时先放开外键，步骤状态跟着换编号，提交后再恢复约束。
    db.exec(
      "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE",
    );
    try {
      const row = db.prepare("SELECT mode FROM project LIMIT 1").get();
      if (!row) throw new Error("项目记录无效");
      db.prepare("UPDATE project SET id=?,name=?,updated_at=?").run(
        id,
        name,
        at,
      );
      db.prepare("UPDATE step_state SET project_id=?").run(id);
      interruptRunningModelRuns(db, at);
      interruptRunningLengthRuns(db, at);
      interruptRunningReviewRuns(db, at);
      interruptRunningDraftRuns(db, at);
      interruptRunningConsistencyRuns(db, at);
      interruptRunningConflictRuns(db, at);
      interruptRunningImageRuns(db, at);
      recoverBatches(db, new Set(), at);
      writeManifest(folder, id, name, String(row.mode));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}
