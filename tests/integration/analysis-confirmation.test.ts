import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importDocx } from "../../apps/desktop/src/main/project-sources";
import { convertDocx } from "../../apps/desktop/src/main/source-conversion";
import {
  projectScopes,
  confirmScope,
} from "../../apps/desktop/src/main/bid-scopes";
import {
  previewRange,
  confirmRange,
} from "../../apps/desktop/src/main/working-range";
import {
  confirmAnalysis,
  saveManualConclusion,
} from "../../apps/desktop/src/main/analysis-results";
import {
  runProjectInfo,
  projectInfo,
} from "../../apps/desktop/src/main/project-info";
import { runProjectOverview } from "../../apps/desktop/src/main/project-overview";
import { runPurchaser } from "../../apps/desktop/src/main/purchaser";
import { runTechnicalScores } from "../../apps/desktop/src/main/technical-scores";
import { runDelivery } from "../../apps/desktop/src/main/delivery";
import { runResponseRequirements } from "../../apps/desktop/src/main/response-requirements";

test("人工确认绑定六项版本，重复确认和相同重跑幂等，结果或范围变化须重新核对", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-confirm-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("确认解析");
    const folder = store.projectFolder(id);
    const versions = {
      projectInfo: 1,
      projectOverview: 1,
      partAInfo: 1,
      techRequirements: 1,
      deliveryAndServiceRequirements: 1,
      responseFileRequirements: 1,
    };
    const expected = { scopeVersion: 1, versions };
    const confirm = () => confirmAnalysis(folder, expected);
    expect(confirm).toThrow("范围");
    const { sourceId } = await importDocx(
      folder,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await convertDocx(folder, sourceId);
    const scope = projectScopes(folder);
    confirmScope(folder, scope.revision, scope.candidates[1].id);
    const version = confirmRange(folder, previewRange(folder).token);
    for (const run of [
      runDelivery,
      runProjectOverview,
      runPurchaser,
      runTechnicalScores,
      runResponseRequirements,
    ])
      run(folder, version);
    expect(confirm).toThrow("必选");
    runProjectInfo(folder, version);
    const status = () => store.open(id)?.steps.analysis;
    expect(status()).toBe("awaiting_confirmation");
    confirm();
    confirm();
    runProjectInfo(folder, version);
    expect(status()).toBe("completed");
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      expect(
        db.prepare("SELECT count(*) AS n FROM analysis_confirmation").get()?.n,
      ).toBe(1);
      expect(
        JSON.parse(
          String(
            db
              .prepare("SELECT result_versions FROM analysis_confirmation")
              .get()?.result_versions,
          ),
        ),
      ).toEqual(versions);
    } finally {
      db.close();
    }
    runProjectInfo(folder, version, () => []);
    expect(status()).toBe("in_progress");
    expect(confirm).toThrow("必选");
    runProjectInfo(folder, version);
    expect(confirm).toThrow("版本");
    expected.versions.projectInfo = 3;
    confirm();
    const request = {
      key: "projectInfo",
      scopeVersion: version,
      resultVersion: 3,
      state: "not_mentioned",
      reason: "核对招标公告第 2 节，仅列联系人。",
    } as const;
    expect(() =>
      saveManualConclusion(folder, { ...request, reason: "   " }),
    ).toThrow("依据");
    saveManualConclusion(folder, request);
    saveManualConclusion(folder, request);
    expect(projectInfo(folder).result).toMatchObject({
      version: 4,
      manual: { state: "not_mentioned", reason: request.reason },
      fields: [],
    });
    expect(status()).toBe("awaiting_confirmation");
    expect(confirm).toThrow("版本");
    expected.versions.projectInfo = 4;
    confirm();
    expect(() => runProjectInfo(folder, version)).toThrow("替换");
    expect(() =>
      saveManualConclusion(folder, { ...request, state: "not_applicable" }),
    ).toThrow("版本");
    saveManualConclusion(folder, {
      ...request,
      resultVersion: 4,
      state: "not_applicable",
      reason: "本标段使用独立项目编号。",
    });
    expect(() =>
      runProjectInfo(folder, { scopeVersion: version, replaceVersion: 4 }),
    ).toThrow("版本");
    runProjectInfo(folder, { scopeVersion: version, replaceVersion: 5 });
    expect(projectInfo(folder).result).toMatchObject({
      version: 6,
      manual: undefined,
    });
    saveManualConclusion(folder, { ...request, resultVersion: 6 });
    expected.versions.projectInfo = 7;
    confirm();
    confirmScope(folder, scope.revision, scope.candidates[0].id);
    expect(status()).toBe("stale");
    expect(confirm).toThrow("范围");
    expected.scopeVersion = confirmRange(folder, previewRange(folder).token);
    expect(confirm).toThrow("必选");
    expect(() =>
      saveManualConclusion(folder, { ...request, resultVersion: 7 }),
    ).toThrow("范围");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
