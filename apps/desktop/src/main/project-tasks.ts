import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

function digest(content: string | Buffer) {
  return createHash("sha256").update(content).digest("hex");
}

export function migrateProjectTasks(db: DatabaseSync) {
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
    } else if (version !== 2) {
      throw new Error("项目数据库版本不受支持");
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// 合成任务的输入在入队时冻结。每个任务只有一个发布单元，路径即已提交检查点。
export function enqueueSampleTask(db: DatabaseSync, input: string) {
  db.prepare(
    "INSERT INTO sample_task(input,input_hash) VALUES (?,?) ON CONFLICT(input_hash) DO NOTHING",
  ).run(input, digest(input));
}

export function resumeSampleTasks(db: DatabaseSync, folder: string) {
  const pending = db
    .prepare(
      "SELECT id FROM sample_task WHERE artifact_path IS NULL ORDER BY id",
    )
    .all();
  for (const { id } of pending) {
    // 短事务串行化同一项目的文件发布和恢复；这里仅处理小型本地合成文本。
    db.exec("BEGIN IMMEDIATE");
    try {
      const task = db
        .prepare(
          "SELECT input,input_hash FROM sample_task WHERE id=? AND artifact_path IS NULL",
        )
        .get(id);
      if (task) {
        const relativePath = `task-artifacts/sample/${id}.txt`;
        const finalPath = join(folder, relativePath);
        const tempPath = finalPath + ".tmp";
        mkdirSync(join(folder, "task-artifacts/sample"), { recursive: true });
        // 仅清理本任务拥有、且数据库确认尚未提交的版本路径。
        rmSync(finalPath, { force: true });
        writeFileSync(tempPath, String(task.input), "utf8");
        if (digest(readFileSync(tempPath)) !== task.input_hash)
          throw new Error("任务产物校验失败");
        renameSync(tempPath, finalPath);
        db.prepare("UPDATE sample_task SET artifact_path=? WHERE id=?").run(
          relativePath,
          id,
        );
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}
