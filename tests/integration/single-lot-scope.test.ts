import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { SINGLE_SCOPE_ID } from "@chengtou/contracts";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";

test("原文没有编号标段时整份文件即范围，可锁定并能取到全部块", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-single-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("单标段");
    const folder = store.projectFolder(id);
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/tender.docx"),
    );
    await convertSource(folder, sourceId);
    const options = projectScopes(folder);
    expect(options).toMatchObject({
      single: true,
      candidates: [],
      confirmedId: null,
      ready: true,
    });
    // 有候选以外的编号一律拒绝，避免绕过真正的选段。
    expect(() => confirmScope(folder, options.revision, "unknown")).toThrow(
      "候选",
    );
    confirmScope(folder, options.revision, SINGLE_SCOPE_ID);
    expect(projectScopes(folder).confirmedId).toBe(SINGLE_SCOPE_ID);
    const preview = previewRange(folder);
    expect(preview.copy).toMatchObject({
      scopeId: SINGLE_SCOPE_ID,
      name: "全部内容",
    });
    // 整份文件：原文的每一块都进工作副本。
    expect(preview.copy.files[0].blocks.length).toBe(
      store.sources(id)[0].blocks.length,
    );
    const version = confirmRange(folder, preview.token);
    expect(version).toBe(1);
    expect(projectScopes(folder).confirmedId).toBe(SINGLE_SCOPE_ID);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("原文有编号标段时不提供整份文件选项，必须选段", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-multi-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("多标段");
    const folder = store.projectFolder(id);
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await convertSource(folder, sourceId);
    const options = projectScopes(folder);
    expect(options.single).toBe(false);
    expect(options.candidates.length).toBeGreaterThan(0);
    expect(() =>
      confirmScope(folder, options.revision, SINGLE_SCOPE_ID),
    ).toThrow("候选");
    confirmScope(folder, options.revision, options.candidates[0].id);
    expect(projectScopes(folder).confirmedId).toBe(options.candidates[0].id);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("旧库迁移后保留原件和已选标段", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-scope-migrate-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("范围迁移");
    const folder = store.projectFolder(id);
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lots.docx"),
    );
    await convertSource(folder, sourceId);
    const options = projectScopes(folder);
    confirmScope(folder, options.revision, options.candidates[1].id);

    // 模拟旧库：把范围表退回只能存标段 id 的形态，再打开时迁移应把选择带过来。
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      db.exec(`CREATE TABLE scope_choice_legacy (
          revision TEXT PRIMARY KEY,
          scope_id INTEGER NOT NULL REFERENCES bid_scope(id)
        );
        INSERT INTO scope_choice_legacy SELECT revision, scope_id FROM scope_choice WHERE whole=0;
        DROP TABLE scope_choice;
        ALTER TABLE scope_choice_legacy RENAME TO scope_choice;
        ALTER TABLE source_file DROP COLUMN removed_at;
        PRAGMA user_version=45;`);
    } finally {
      db.close();
    }
    store.open(id);
    const migrated = projectScopes(folder);
    expect(migrated.confirmedId).toBe(options.candidates[1].id);
    expect(migrated.single).toBe(false);
    expect(store.sources(id)).toHaveLength(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
