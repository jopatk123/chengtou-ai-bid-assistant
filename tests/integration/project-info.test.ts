import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importDocx } from "../../apps/desktop/src/main/project-sources";
import { convertDocx } from "../../apps/desktop/src/main/source-conversion";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/bid-scopes";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/working-range";
import {
  runProjectInfo,
  projectInfo,
} from "../../apps/desktop/src/main/project-info";

test("解析只用锁定快照，拒绝跨标段或无依据的固定响应，保留旧版并可重跑", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-info-"));
  try {
    const store = new ProjectStore(root),
      p = store.create("解析测试"),
      folder = store.projectFolder(p.id);
    expect(() => runProjectInfo(folder, 1)).toThrow();
    const { sourceId } = await importDocx(
      folder,
      resolve("resources/fixtures/lots.docx"),
    );
    await convertDocx(folder, sourceId);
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
    choose(0);
    expect(store.open(p.id)?.steps.analysis).toBe("stale");
    expect(() => runProjectInfo(folder, v1)).toThrow();
    const v2 = confirmRange(folder, previewRange(folder).token);
    expect(projectInfo(folder)).toEqual({ ...before, lockedVersion: v2 });
    expect(() => runProjectInfo(folder, v1)).toThrow();
    runProjectInfo(folder, v2);
    expect(projectInfo(folder).result).toMatchObject({
      scopeVersion: v2,
      fields: [{ value: "LOT-A", source: { ordinal: 1 } }],
    });
    expect(store.open(p.id)?.steps.analysis).toBe("in_progress");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
