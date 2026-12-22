import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  confirmScope,
  projectScopes,
  recordScopeCandidates,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";

test("固定识别响应只能引用当前原文；用户选择独立保存，来源变化要求重核", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-lots-"));
  try {
    const store = new ProjectStore(root);
    const project = store.create("标段确认");
    const folder = store.projectFolder(project.id);
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lots.docx"),
    );
    await convertSource(folder, sourceId);
    const previous = new DatabaseSync(join(folder, "project.db"));
    try {
      previous.exec(
        "DROP TRIGGER invalidate_project_info; DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; DROP TABLE section_adoption; DROP TABLE section_candidate; DROP TABLE project_fact_confirmation; DROP TABLE outline_confirmation; DROP TABLE outline_score_mapping; DROP TABLE outline_draft; DROP TABLE analysis_confirmation; DROP TABLE analysis_result; DROP TABLE scope_version; DROP TABLE scope_choice; DROP TABLE bid_scope; PRAGMA user_version=4",
      );
    } finally {
      previous.close();
    }
    store.open(project.id);
    expect(projectScopes(folder).candidates.map((item) => item.name)).toEqual([
      "第一标段：设备巡检",
      "第二标段：管网维护",
    ]);
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      db.exec("DELETE FROM bid_scope");
      expect(() =>
        recordScopeCandidates(db, sourceId, 1, [
          { name: "无依据标段", ordinal: 0 },
        ]),
      ).toThrow();
      expect(() =>
        recordScopeCandidates(db, sourceId, 2, [
          { name: "设备巡检", ordinal: 0 },
        ]),
      ).toThrow();
      const fixture = JSON.parse(
        readFileSync("resources/fixtures/scope-response.json", "utf8"),
      );
      recordScopeCandidates(db, sourceId, 1, fixture);
    } finally {
      db.close();
    }
    const { candidates, confirmedId, revision } = projectScopes(folder);
    expect(confirmedId).toBeNull();
    expect(candidates.map((c) => c.name)).toEqual(["设备巡检", "管网维护"]);
    expect(candidates[1].source).toMatchObject({
      fileId: sourceId,
      generation: 1,
      ordinal: 2,
    });
    expect(() => confirmScope(folder, revision, "不存在")).toThrow();
    confirmScope(folder, revision, candidates[1].id);
    confirmScope(folder, revision, candidates[1].id);
    expect(store.open(project.id)?.steps.import).toBe("in_progress");
    expect(projectScopes(folder).confirmedId).toBe(candidates[1].id);
    const extra = await importSource(
      folder,
      resolve("resources/fixtures/tender.docx"),
    );
    const changed = projectScopes(folder);
    expect(changed.ready).toBe(false);
    expect(changed.confirmedId).toBeNull();
    expect(() =>
      confirmScope(folder, changed.revision, candidates[0].id),
    ).toThrow();
    await convertSource(folder, extra.sourceId);
    expect(() => confirmScope(folder, revision, candidates[0].id)).toThrow();
    expect(projectScopes(folder).candidates).toHaveLength(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
