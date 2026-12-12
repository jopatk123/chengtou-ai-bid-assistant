import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dismissFinishedReviewRuns } from "../outline/outline-review-ai-runs";
import { dismissFinishedDraftRuns } from "../facts/fact-draft-runs";
import { dismissFinishedConflictRuns } from "../ingest/conflict-model-runs";
import { migrateProject } from "../../project-schema";
import { dismissFinishedConsistencyRuns } from "./consistency-model-runs";
import { dismissFinishedImageRuns } from "./asset-image-runs";
import { dismissFinishedBatches } from "./section-batch-store";
import { dismissFinishedLengthRuns } from "./section-length-runs";
import { dismissFinishedModelRuns } from "./section-model-runs";

/**
 * 把项目里已成功的记录从任务列表清理掉（FR-TSK-10）。
 * 记录本身保留，章节和导出件仍可追溯。
 */
export function dismissFinishedTasks(folder: string): number {
  const file = join(folder, "project.db");
  if (!existsSync(file)) throw new Error("项目数据库不存在");
  const db = new DatabaseSync(file);
  try {
    // 写入前先升级结构，旧项目库没有清理标记列。
    migrateProject(db);
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    try {
      const at = new Date().toISOString();
      const dismissed =
        dismissFinishedModelRuns(db, at) +
        dismissFinishedLengthRuns(db, at) +
        dismissFinishedBatches(db, at) +
        dismissFinishedReviewRuns(db, at) +
        dismissFinishedDraftRuns(db, at) +
        dismissFinishedConsistencyRuns(db, at) +
        dismissFinishedConflictRuns(db, at) +
        dismissFinishedImageRuns(db, at);
      db.exec("COMMIT");
      return dismissed;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}
