import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/bid-scopes";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  importSource,
  setSourceRole,
} from "../../apps/desktop/src/main/project-sources";
import { convertSource } from "../../apps/desktop/src/main/source-conversion";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/working-range";

test("角色改动使已锁定范围待复核，无效角色和未知文件被拒绝", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-role-"));
  try {
    const store = new ProjectStore(root);
    const project = store.create("源文件角色");
    const folder = store.projectFolder(project.id);
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lots.docx"),
    );
    await convertSource(folder, sourceId);
    const options = projectScopes(folder);
    confirmScope(folder, options.revision, options.candidates[0].id);
    expect(confirmRange(folder, previewRange(folder).token)).toBe(1);
    expect(store.open(project.id)?.steps.import).toBe("completed");

    expect(store.sources(project.id)[0].role).toBe("tender");
    setSourceRole(folder, sourceId, "addendum");
    expect(store.sources(project.id)[0].role).toBe("addendum");
    expect(store.open(project.id)?.steps.import).toBe("stale");

    // 重复设为同一角色不改记录，也不改变已锁定范围的状态。
    setSourceRole(folder, sourceId, "addendum");
    expect(store.open(project.id)?.steps.import).toBe("stale");

    expect(() => setSourceRole(folder, sourceId, "other" as never)).toThrow(
      "源文件角色无效",
    );
    expect(() => setSourceRole(folder, "missing", "tender")).toThrow(
      "源文件不存在",
    );

    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      expect(() =>
        db.prepare("UPDATE source_file SET role='other'").run(),
      ).toThrow();
    } finally {
      db.close();
    }

    setSourceRole(folder, sourceId, "tender");
    expect(confirmRange(folder, previewRange(folder).token)).toBe(2);
    expect(store.open(project.id)?.steps.import).toBe("completed");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
