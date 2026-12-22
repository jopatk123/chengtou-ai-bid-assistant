import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { editAnalysisFields } from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import {
  runResponseRequirements,
  responseRequirements,
} from "../../apps/desktop/src/main/response-requirements";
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
  projectOverview,
  runProjectOverview,
} from "../../apps/desktop/src/main/modules/project/project-overview";

test("概述结果随锁定标段独立发布，重跑幂等，过期版本不能执行", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-overview-"));
  try {
    const store = new ProjectStore(root),
      p = store.create("项目概述"),
      folder = store.projectFolder(p.id);
    expect(() => runProjectOverview(folder, 1)).toThrow();
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await convertSource(folder, sourceId);
    const options = projectScopes(folder);
    const lock = (index: number) => {
      confirmScope(folder, options.revision, options.candidates[index].id);
      return confirmRange(folder, previewRange(folder).token);
    };
    const v1 = lock(1);
    runProjectOverview(folder, v1);
    const initial = projectOverview(folder);
    expect(initial.result?.clauses).toMatchObject([
      {
        text: "本标段负责城区管网维护。",
        source: { fileId: sourceId, generation: 1, ordinal: 4 },
      },
    ]);
    runProjectOverview(folder, v1);
    expect(projectOverview(folder)).toEqual(initial);
    runResponseRequirements(folder, v1);
    const original = responseRequirements(folder).result!;
    expect(original.clauses).toHaveLength(2);
    const values = [original.clauses[0].text, "附件要求\n  须标注版本。"];
    const edit = { scopeVersion: v1, resultVersion: original.version, values };
    editAnalysisFields(folder, "responseFileRequirements", edit);
    editAnalysisFields(folder, "responseFileRequirements", edit);
    const edited = responseRequirements(folder).result!;
    expect(edited).toMatchObject({
      version: original.version + 1,
      userEdited: true,
      clauses: [
        original.clauses[0],
        { ...original.clauses[1], text: values[1] },
      ],
    });
    expect(() =>
      editAnalysisFields(folder, "responseFileRequirements", {
        ...edit,
        values: [values[0], "旧页面修改"],
      }),
    ).toThrow("版本");
    expect(() => runResponseRequirements(folder, v1)).toThrow("替换");
    const v2 = lock(0);
    runResponseRequirements(folder, { scopeVersion: v2, pendingOnly: true });
    expect(responseRequirements(folder).result).toEqual(edited);
    expect(() =>
      editAnalysisFields(folder, "responseFileRequirements", {
        ...edit,
        scopeVersion: v2,
        resultVersion: edited.version,
      }),
    ).toThrow("范围");
    runResponseRequirements(folder, {
      scopeVersion: v2,
      replaceVersion: edited.version,
    });
    expect(responseRequirements(folder).result?.userEdited).toBe(false);
    expect(store.open(p.id)?.steps.analysis).toBe("stale");
    expect(() => runProjectOverview(folder, v1)).toThrow();
    expect(projectOverview(folder)).toEqual({ ...initial, lockedVersion: v2 });
    runProjectOverview(folder, v2);
    expect(projectOverview(folder).result).toMatchObject({
      version: 2,
      clauses: [{ text: "本标段承担设备巡检。", source: { ordinal: 1 } }],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
