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
import { delivery, runDelivery } from "../../apps/desktop/src/main/delivery";

test("交付要求只读取当前锁定标段，保留期限起算条件与表格行出处", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-delivery-"));
  try {
    const store = new ProjectStore(root),
      p = store.create("交付"),
      folder = store.projectFolder(p.id);
    expect(() => runDelivery(folder, 1)).toThrow();
    const { sourceId } = await importSource(
      folder,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await convertSource(folder, sourceId);
    const options = projectScopes(folder);
    confirmScope(folder, options.revision, options.candidates[1].id);
    const v1 = confirmRange(folder, previewRange(folder).token);
    runDelivery(folder, v1);
    const initial = delivery(folder);
    expect(initial.result?.fields).toMatchObject([
      {
        label: "服务期限",
        value: "自开工通知之日起十二个月",
        source: { fileId: sourceId, generation: 1, ordinal: 6, row: 2 },
      },
      {
        label: "交付要求",
        value: "每月底提交巡检报告。",
        source: { ordinal: 6, row: 2 },
      },
    ]);
    runDelivery(folder, v1);
    expect(delivery(folder)).toEqual(initial);
    const fields = initial.result!.fields;
    const values = fields.map((field, index) =>
      index === fields.length - 1
        ? "每月底提交经复核的巡检报告。"
        : field.value,
    );
    const edit = { scopeVersion: v1, resultVersion: 1, values };
    editAnalysisFields(folder, "deliveryAndServiceRequirements", edit);
    editAnalysisFields(folder, "deliveryAndServiceRequirements", edit);
    const edited = delivery(folder);
    expect(edited.result).toMatchObject({
      userEdited: true,
      version: 2,
      fields: fields.map((field, index) => ({
        ...field,
        value: values[index],
      })),
    });
    expect(() => runDelivery(folder, v1)).toThrow("替换");
    confirmScope(folder, options.revision, options.candidates[0].id);
    expect(store.open(p.id)?.steps.analysis).toBe("stale");
    const v2 = confirmRange(folder, previewRange(folder).token);
    expect(() => runDelivery(folder, v1)).toThrow();
    expect(delivery(folder)).toEqual({ ...edited, lockedVersion: v2 });
    runDelivery(folder, { scopeVersion: v2, pendingOnly: true });
    expect(delivery(folder).result).toEqual(edited.result);
    expect(() =>
      editAnalysisFields(folder, "deliveryAndServiceRequirements", {
        ...edit,
        scopeVersion: v2,
        resultVersion: 2,
      }),
    ).toThrow("范围");
    runDelivery(folder, { scopeVersion: v2, replaceVersion: 2 });
    expect(delivery(folder).result).toMatchObject({
      version: 3,
      scopeVersion: v2,
      fields: [
        {
          label: "服务期限",
          value: "合同签订之日起六个月",
          source: { ordinal: 1 },
        },
      ],
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
