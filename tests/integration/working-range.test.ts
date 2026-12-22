import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import type { SourceBlock } from "@chengtou/contracts";

test("锁定所选标段及公共条款，过期预览不能提交，历史副本可重建", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-range-"));
  try {
    const store = new ProjectStore(root),
      project = store.create("工作副本");
    const folder = store.projectFolder(project.id);
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lots.docx"),
    );
    await convertSource(folder, sourceId);
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      const add = (block: SourceBlock) =>
        db
          .prepare("INSERT INTO source_block VALUES (?,1,?,?)")
          .run(sourceId, block.ordinal, JSON.stringify(block));
      add({ ordinal: 4, kind: "heading", level: 2, text: "管网巡检频率" });
      add({ ordinal: 5, kind: "paragraph", text: "每周两次" });
      add({ ordinal: 6, kind: "heading", level: 1, text: "通用交付要求" });
      add({ ordinal: 7, kind: "paragraph", text: "所有标段均须提交记录。" });
    } finally {
      db.close();
    }
    const choose = (index: number) => {
      const opts = projectScopes(folder);
      confirmScope(folder, opts.revision, opts.candidates[index].id);
    };
    expect(() => previewRange(folder)).toThrow();
    choose(1);
    const p = previewRange(folder);
    expect(p.copy.files[0].blocks.map((b) => b.ordinal)).toEqual([
      2, 3, 4, 5, 6, 7,
    ]);
    expect(store.open(project.id)?.steps.import).toBe("in_progress");
    const fail = new DatabaseSync(join(folder, "project.db"));
    try {
      fail.exec(
        "CREATE TRIGGER stop_lock BEFORE UPDATE ON step_state WHEN NEW.status='completed' BEGIN SELECT RAISE(ABORT,'interrupt'); END",
      );
      expect(() => confirmRange(folder, p.token)).toThrow("interrupt");
      expect(store.open(project.id)?.steps.import).toBe("in_progress");
      expect(readdirSync(join(folder, "sources/working"))).toEqual([]);
      fail.exec("DROP TRIGGER stop_lock");
    } finally {
      fail.close();
    }
    const first = confirmRange(folder, p.token);
    expect(first).toBe(1);
    expect(confirmRange(folder, p.token)).toBe(first);
    expect(store.open(project.id)?.steps.import).toBe("completed");
    expect(previewRange(folder)).toEqual({ ...p, version: first });
    const dir = join(folder, "sources/working"),
      file = join(dir, "scope-1.md");
    const md = readFileSync(file, "utf8");
    expect(md).toContain(sourceId + " / 1 / 2");
    expect(md).not.toContain("每周巡检主机");
    choose(0);
    expect(store.open(project.id)?.steps.import).not.toBe("completed");
    expect(() => confirmRange(folder, p.token)).toThrow();
    const alternative = previewRange(folder);
    expect(alternative.copy.files[0].blocks.map((b) => b.ordinal)).toEqual([
      0, 1, 6, 7,
    ]);
    expect(confirmRange(folder, alternative.token)).toBe(2);
    rmSync(file);
    writeFileSync(join(dir, "scope-3.md"), "未提交");
    store.open(project.id);
    expect(readdirSync(dir).sort()).toEqual(["scope-1.md", "scope-2.md"]);
    expect(readFileSync(file, "utf8")).toBe(md);
    const extra = await importSource(
      folder,
      resolve("resources/fixtures/tender.docx"),
    );
    expect(store.open(project.id)?.steps.import).toBe("stale");
    expect(() => confirmRange(folder, alternative.token)).toThrow();
    await convertSource(folder, extra.sourceId);
    choose(0);
    const more = previewRange(folder);
    expect(
      more.copy.files.find((f) => f.id === extra.sourceId)?.blocks,
    ).toHaveLength(4);
    expect(confirmRange(folder, more.token)).toBe(3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
