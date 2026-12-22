import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { editAnalysisFields } from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  projectScopes,
  confirmScope,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import {
  runProjectInfo,
  projectInfo,
} from "../../apps/desktop/src/main/modules/project/project-info";
import {
  runTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/modules/outline/technical-scores";

test("两项解析独立发布，换标段后保留旧评分并拒绝旧版本执行", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-scores-"));
  try {
    const store = new ProjectStore(root),
      project = store.create("评分"),
      folder = store.projectFolder(project.id);
    expect(() => runTechnicalScores(folder, 1)).toThrow();
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await convertSource(folder, sourceId);
    const opts = projectScopes(folder);
    function lock(index: number) {
      confirmScope(folder, opts.revision, opts.candidates[index].id);
      return confirmRange(folder, previewRange(folder).token);
    }
    const v1 = lock(1);
    runProjectInfo(folder, v1);
    const info = projectInfo(folder);
    const previous = new DatabaseSync(join(folder, "project.db"));
    try {
      previous.exec(`CREATE TABLE project_info_result(version INTEGER PRIMARY KEY,scope_version INTEGER NOT NULL REFERENCES scope_version(version),fields_json TEXT NOT NULL,error TEXT,created_at TEXT NOT NULL);
        INSERT INTO project_info_result SELECT version,scope_version,payload_json,error,created_at FROM analysis_result WHERE item_key='projectInfo';
        DROP TABLE section_batch_item; DROP TABLE section_batch; DROP TABLE suboutline_confirmation; DROP TABLE section_model_run; DROP TABLE section_offline_candidate; DROP TABLE section_writing_plan; DROP TABLE section_body_edit; DROP TABLE draft_export_file; DROP TABLE draft_export_snapshot; DROP TABLE section_adoption; DROP TABLE section_candidate; DROP TABLE project_fact_confirmation; DROP TABLE outline_confirmation; DROP TABLE outline_score_mapping; DROP TABLE outline_draft; DROP TABLE analysis_confirmation; DROP TABLE analysis_result; PRAGMA user_version=7;`);
    } finally {
      previous.close();
    }
    store.open(project.id);
    expect(projectInfo(folder)).toEqual(info);
    runTechnicalScores(folder, v1);
    const initial = technicalScores(folder);
    expect(initial.result?.items).toMatchObject([
      {
        name: "管网维护方案",
        points: 12.5,
        criterion: "覆盖巡检和应急修复得 12.5 分。",
        row: 2,
      },
    ]);
    expect(initial.result?.rules).toMatchObject([
      { text: "评委独立打分。", row: 3 },
    ]);
    const item = initial.result!.items[0];
    expect(initial.result!.sources[item.sourceKey]).toMatchObject({
      fileId: sourceId,
      generation: 1,
      ordinal: 5,
    });
    runTechnicalScores(folder, v1);
    expect(technicalScores(folder)).toEqual(initial);
    expect(projectInfo(folder)).toEqual(info);
    const edit = {
      scopeVersion: v1,
      resultVersion: 1,
      values: [
        "管网维护方案（复核）",
        "13.25",
        "覆盖巡检和应急修复得 13.25 分。",
        "由评委分别打分。",
      ],
    };
    for (const points of ["", "0", "-2", "Infinity", "13分"]) {
      expect(() =>
        editAnalysisFields(folder, "techRequirements", {
          ...edit,
          values: [item.name, points, item.criterion, "由评委分别打分。"],
        }),
      ).toThrow();
    }
    expect(technicalScores(folder)).toEqual(initial);
    editAnalysisFields(folder, "techRequirements", edit);
    editAnalysisFields(folder, "techRequirements", edit);
    new ProjectStore(root).open(project.id);
    const edited = technicalScores(folder);
    expect(edited.result).toMatchObject({
      version: 2,
      userEdited: true,
      items: [
        {
          ...item,
          name: edit.values[0],
          points: 13.25,
          criterion: edit.values[2],
        },
      ],
      rules: [{ ...initial.result!.rules[0], text: edit.values[3] }],
      sources: initial.result!.sources,
    });
    expect(() =>
      editAnalysisFields(folder, "techRequirements", {
        ...edit,
        values: ["旧版本", "8", "旧标准", "旧说明"],
      }),
    ).toThrow("版本");
    expect(() => runTechnicalScores(folder, v1)).toThrow("替换");
    const v2 = lock(0);
    expect(() => runTechnicalScores(folder, v1)).toThrow();
    expect(technicalScores(folder)).toEqual({ ...edited, lockedVersion: v2 });
    runTechnicalScores(folder, { scopeVersion: v2, pendingOnly: true });
    expect(technicalScores(folder).result).toEqual(edited.result);
    runTechnicalScores(folder, { scopeVersion: v2, replaceVersion: 2 });
    expect(technicalScores(folder).result?.items).toMatchObject([
      { name: "设备巡检方案", points: 7 },
    ]);
    expect(store.open(project.id)?.steps.analysis).toBe("stale");
    runProjectInfo(folder, v2);
    expect(store.open(project.id)?.steps.analysis).toBe("in_progress");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
