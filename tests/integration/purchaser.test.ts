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
  purchaser,
  runPurchaser,
} from "../../apps/desktop/src/main/modules/analysis/purchaser";

test("甲方结果随锁定标段独立发布，重跑幂等，过期版本不能执行", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-purchaser-"));
  try {
    const store = new ProjectStore(root),
      p = store.create("采购人核对"),
      folder = store.projectFolder(p.id);
    expect(() => runPurchaser(folder, 1)).toThrow();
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
    runPurchaser(folder, v1);
    const initial = purchaser(folder);
    expect(initial.result?.fields).toMatchObject([
      {
        label: "采购人",
        value: "测试管网中心",
        source: { fileId: sourceId, generation: 1, ordinal: 7, row: 3 },
      },
      { label: "联系人", value: "采购联络员", source: { row: 3 } },
      { label: "联系电话", value: "010-00000001", source: { row: 3 } },
    ]);
    runPurchaser(folder, v1);
    expect(purchaser(folder)).toEqual(initial);
    const fields = initial.result!.fields;
    const values = fields.map((field, index) =>
      index === fields.length - 1 ? "010-00000003" : field.value,
    );
    const edit = { scopeVersion: v1, resultVersion: 1, values };
    editAnalysisFields(folder, "partAInfo", edit);
    editAnalysisFields(folder, "partAInfo", edit);
    const edited = purchaser(folder);
    expect(edited.result).toMatchObject({
      userEdited: true,
      version: 2,
      fields: fields.map((field, index) => ({
        ...field,
        value: values[index],
      })),
    });
    expect(() => runPurchaser(folder, v1)).toThrow("替换");
    const v2 = lock(0);
    expect(store.open(p.id)?.steps.analysis).toBe("stale");
    expect(() => runPurchaser(folder, v1)).toThrow();
    expect(purchaser(folder)).toEqual({ ...edited, lockedVersion: v2 });
    runPurchaser(folder, { scopeVersion: v2, pendingOnly: true });
    expect(purchaser(folder).result).toEqual(edited.result);
    expect(() =>
      editAnalysisFields(folder, "partAInfo", {
        ...edit,
        scopeVersion: v2,
        resultVersion: 2,
      }),
    ).toThrow("范围");
    runPurchaser(folder, { scopeVersion: v2, replaceVersion: 2 });
    expect(purchaser(folder).result).toMatchObject({
      version: 3,
      fields: [
        { label: "采购人", value: "甲标段测试单位", source: { ordinal: 1 } },
      ],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
