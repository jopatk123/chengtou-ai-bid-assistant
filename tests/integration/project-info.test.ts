import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { editProjectInfo } from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importSource } from "../../apps/desktop/src/main/modules/ingest/project-sources";
import { convertSource } from "../../apps/desktop/src/main/modules/ingest/source-conversion";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/modules/project/bid-scopes";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/modules/project/working-range";
import {
  runProjectInfo,
  projectInfo,
} from "../../apps/desktop/src/main/modules/project/project-info";

test("解析只用锁定快照，拒绝跨标段或无依据的固定响应，保留旧版并可重跑", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-info-"));
  try {
    const store = new ProjectStore(root),
      p = store.create("解析测试"),
      folder = store.projectFolder(p.id);
    expect(() => runProjectInfo(folder, 1)).toThrow();
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lots.docx"),
    );
    await convertSource(folder, sourceId);
    const options = projectScopes(folder);
    const choose = (idx: number) =>
      confirmScope(folder, options.revision, options.candidates[idx].id);
    choose(1);
    const v1 = confirmRange(folder, previewRange(folder).token);
    const [response] = JSON.parse(
      readFileSync("resources/fixtures/project-info-response.json", "utf8"),
    );
    const valid = { ...response, fileId: sourceId };
    for (const wrong of [
      { ordinal: 1, value: "LOT-A" },
      { generation: 2 },
      { label: "预算金额" },
      { value: "虚构编号" },
      { fileId: "其他文件" },
    ]) {
      runProjectInfo(folder, v1, () => [{ ...valid, ...wrong }]);
      expect(projectInfo(folder).result?.error).toContain("不符");
    }
    runProjectInfo(folder, v1, () => [valid]);
    const before = projectInfo(folder);
    expect(before.result?.fields).toMatchObject([
      {
        label: "项目编号",
        value: "LOT-B",
        source: { fileId: sourceId, generation: 1, ordinal: 3 },
      },
    ]);
    runProjectInfo(folder, v1);
    expect(projectInfo(folder)).toEqual(before);
    const version = before.result!.version;
    const edit = {
      scopeVersion: v1,
      resultVersion: version,
      values: ["LOT-B（复核）"],
    };
    expect(() => editProjectInfo(folder, { ...edit, values: [" "] })).toThrow(
      "不能为空",
    );
    expect(() =>
      editProjectInfo(folder, { ...edit, values: ["一", "二"] }),
    ).toThrow();
    editProjectInfo(folder, { ...edit, values: ["LOT-B"] });
    expect(projectInfo(folder)).toEqual(before);
    editProjectInfo(folder, edit);
    editProjectInfo(folder, edit);
    expect(() =>
      editProjectInfo(folder, { ...edit, values: ["旧页面修改"] }),
    ).toThrow("版本");
    const edited = projectInfo(folder);
    expect(edited.result).toMatchObject({
      version: version + 1,
      userEdited: true,
      fields: [
        { value: "LOT-B（复核）", source: before.result!.fields[0].source },
      ],
    });
    expect(() => runProjectInfo(folder, v1)).toThrow("替换");
    choose(0);
    expect(store.open(p.id)?.steps.analysis).toBe("stale");
    expect(() => runProjectInfo(folder, v1)).toThrow();
    const v2 = confirmRange(folder, previewRange(folder).token);
    expect(projectInfo(folder)).toEqual({ ...edited, lockedVersion: v2 });
    expect(() => runProjectInfo(folder, v1)).toThrow();
    expect(() =>
      editProjectInfo(folder, {
        ...edit,
        scopeVersion: v2,
        resultVersion: version + 1,
      }),
    ).toThrow("范围");
    runProjectInfo(folder, { scopeVersion: v2, pendingOnly: true });
    expect(projectInfo(folder).result).toEqual(edited.result);
    expect(() =>
      runProjectInfo(folder, { scopeVersion: v2, replaceVersion: version }),
    ).toThrow("版本");
    runProjectInfo(folder, { scopeVersion: v2, replaceVersion: version + 1 });
    expect(projectInfo(folder).result).toMatchObject({
      scopeVersion: v2,
      fields: [{ value: "LOT-A", source: { ordinal: 1 } }],
    });
    expect(store.open(p.id)?.steps.analysis).toBe("in_progress");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
