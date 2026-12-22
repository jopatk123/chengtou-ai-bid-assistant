import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { enqueueSampleTask } from "../../apps/desktop/src/main/modules/project/project-tasks";

test("改名后进程退出：旧版本与检查点一致，重开只发布一次新版本", () => {
  const root = mkdtempSync(join(tmpdir(), "bid-recovery-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("恢复演练");
    const folder = join(root, id);
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      // 还原上版数据库结构，走正式的项目打开入口升级。
      db.exec(
        "DROP TRIGGER invalidate_project_info; DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; DROP TABLE section_adoption; DROP TABLE section_candidate; DROP TABLE project_fact_confirmation; DROP TABLE outline_confirmation; DROP TABLE outline_score_mapping; DROP TABLE outline_draft; DROP TABLE analysis_confirmation; DROP TABLE analysis_result; DROP TABLE scope_version; DROP TABLE scope_choice; DROP TABLE bid_scope; DROP TABLE source_block; DROP TABLE source_file; DROP TABLE sample_task; PRAGMA user_version=1",
      );
      expect(store.list()).toHaveLength(1);
      store.open(id);
      const versions = JSON.parse(
        readFileSync("resources/fixtures/recovery-versions.json", "utf8"),
      ) as { first: string; second: string };
      enqueueSampleTask(db, versions.first);
      store.open(id);
      const checkpoints = () =>
        db
          .prepare("SELECT artifact_path FROM sample_task ORDER BY id")
          .all()
          .map((row) => row.artifact_path);
      const [old] = checkpoints();
      expect(typeof old).toBe("string");
      enqueueSampleTask(db, versions.second);

      // 在独立进程替换文件改名的返回点，真实写盘后立即退出，跳过所有清理。
      const worker = `
        import fs from "node:fs";
        import { syncBuiltinESMExports } from "node:module";
        import { DatabaseSync } from "node:sqlite";
        import { join } from "node:path";
        const [folder,moduleUrl] = process.argv.slice(1);
        const rename = fs.renameSync;
        fs.renameSync = (...args) => { rename(...args); process.exit(83); };
        syncBuiltinESMExports();
        const {resumeSampleTasks} = await import(moduleUrl);
        resumeSampleTasks(new DatabaseSync(join(folder,"project.db")),folder);
      `;
      const result = spawnSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          worker,
          folder,
          pathToFileURL(
            resolve("apps/desktop/src/main/modules/project/project-tasks.ts"),
          ).href,
        ],
        { encoding: "utf8", timeout: 10000 },
      );
      expect(result.status, result.stderr).toBe(83);
      expect(checkpoints()).toEqual([old, null]);
      expect(readFileSync(join(folder, String(old)), "utf8")).toBe(
        versions.first,
      );
      expect(readdirSync(join(folder, "task-artifacts/sample")).sort()).toEqual(
        ["1.txt", "2.txt"],
      );
      new ProjectStore(root).open(id);
      const [previous, current] = checkpoints();
      expect(previous).toBe(old);
      expect(readFileSync(join(folder, String(current)), "utf8")).toBe(
        versions.second,
      );
      enqueueSampleTask(db, versions.second);
      store.open(id);
      expect(checkpoints()).toEqual([old, current]);
      expect(readdirSync(join(folder, "task-artifacts/sample")).sort()).toEqual(
        ["1.txt", "2.txt"],
      );
    } finally {
      db.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
