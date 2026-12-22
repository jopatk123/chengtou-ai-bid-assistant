import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { addLibraryAssets } from "../../apps/desktop/src/main/modules/library/assets";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import JSZip from "jszip";
import { test, expect } from "vitest";
import { prepareWritingProject, runModelBody } from "./support/writing-project";
import { writeTemplateDraft } from "./support/template-draft";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { importTemplateDraft } from "../../apps/desktop/src/main/modules/template/template-import";
import {
  confirmTemplate,
  reopenTemplate,
} from "../../apps/desktop/src/main/modules/template/template-field-edit";
import { buildBusinessFilledDraft } from "../../apps/desktop/src/main/modules/business/business-fill-docx";
import {
  readBusinessFill,
  setBusinessFieldValue,
} from "../../apps/desktop/src/main/modules/business/business-fill";
import {
  buildRuleTables,
  confirmRuleTables,
  updateRuleTableCell,
} from "../../apps/desktop/src/main/modules/business/business-rule-tables";
import {
  previewDraftExport,
  renderFrozenDraftExport,
} from "../../apps/desktop/src/main/modules/export/draft-export";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/modules/export/draft-export-file";

function current(folder: string) {
  const review = previewDraftExport(folder);
  if (review.status !== "ready") throw new Error(review.status);
  return review;
}

test("合册锁定字段、规则表和模式，首次无需生成底稿，改值后不复用旧稿", async () => {
  const project = await prepareWritingProject();
  const { folder, root, id } = project;
  try {
    const store = new ProjectStore(root);
    for (const chapter of project.chapters)
      (await runModelBody(project, chapter, "逐项记录巡检过程。")).adopt();
    const technical = current(folder);
    await publishDraftExport(folder, technical.reviewKey);
    store.switchMode(id, "full");
    const missing = current(folder);
    expect(missing.warnings.some((w) => w.kind === "business")).toBe(true);
    await expect(publishDraftExport(folder, missing.reviewKey)).rejects.toThrow(
      "商务模版",
    );
    const path = join(root, "模版.docx");
    await writeTemplateDraft(path, ["致函单位"]);
    await importTemplateDraft(folder, path);
    confirmTemplate(folder);
    const field = readBusinessFill(folder).values[0];
    setBusinessFieldValue(folder, field.fieldId, "旧单位");
    buildRuleTables(folder);
    const tables = confirmRuleTables(folder);
    const index = tables.tables.find((t) => t.result.key === "score_index")!;
    const first = current(folder);
    await expect(
      publishDraftExport(folder, first.reviewKey, { mode: "final" }),
    ).rejects.toThrow("待复核");
    await publishDraftExport(folder, first.reviewKey);
    const page = await readDraftExportPage(folder);
    expect(page.history.map((row) => row.fileStatus)).toEqual([
      "verified",
      "verified",
    ]);
    const snapshot = page.latest!.id;
    const original = readFileSync(
      await verifiedDraftExportPath(folder, snapshot),
    );
    const doc = async (bytes: Buffer) =>
      (await JSZip.loadAsync(bytes)).file("word/document.xml")!.async("string");
    expect(await doc(original)).toMatch(
      /逐项记录巡检过程。.*评分索引表.*PAGEREF.*旧单位/s,
    );
    await buildBusinessFilledDraft(folder);
    setBusinessFieldValue(folder, field.fieldId, "新单位");
    const changed = current(folder);
    expect(changed.reviewKey).not.toBe(first.reviewKey);
    await expect(publishDraftExport(folder, first.reviewKey)).rejects.toThrow(
      "重新预检",
    );
    updateRuleTableCell(folder, {
      tableId: index.id,
      rowId: index.result.rows[0].id,
      column: "summary",
      value: "变更后的响应位置",
    });
    const deviation = tables.tables.find((t) => t.result.key === "deviation")!;
    for (const row of deviation.result.rows)
      updateRuleTableCell(folder, {
        tableId: deviation.id,
        rowId: row.id,
        column: "conclusion",
        value: "无偏离",
      });
    confirmRuleTables(folder);
    const next = current(folder);
    expect(next.reviewKey).not.toBe(changed.reviewKey);
    await publishDraftExport(folder, next.reviewKey, { mode: "final" });
    const latest = (await readDraftExportPage(folder)).latest!;
    const content = await doc(
      readFileSync(await verifiedDraftExportPath(folder, latest.id, "final")),
    );
    expect(content).toContain("新单位");
    expect(content).toContain("变更后的响应位置");
    expect(content).not.toContain("旧单位");
    reopenTemplate(folder);
    store.switchMode(id, "technical");
    expect(await renderFrozenDraftExport(folder, snapshot)).toEqual(original);
    expect(
      (await readDraftExportPage(folder)).history.every(
        (r) => r.fileStatus === "verified",
      ),
    ).toBe(true);
  } finally {
    project.cleanup();
  }
});

test("附件预检识别缺页，冻结后脱离资信库仍能逐字节重导", async () => {
  const project = await prepareWritingProject();
  const { folder, root, id } = project;
  try {
    for (const chapter of project.chapters)
      (await runModelBody(project, chapter, "检查附件。")).adopt();
    new ProjectStore(root).switchMode(id, "full");
    const library = join(root, "library.db");
    configureLibraryPath(library);
    const added = addLibraryAssets(library, {
      kind: "资质证书",
      tags: [],
      paths: [resolve("resources/brand/logo-mark.png")],
    });
    if (added.status !== "imported") throw new Error(added.status);
    const asset = added.assets[0].id;
    const path = join(root, "底稿.docx");
    await writeTemplateDraft(path, ["营业执照"]);
    await importTemplateDraft(folder, path);
    const field = confirmTemplate(folder).fields[0];
    const attach = (ids: string[]) => {
      const db = new DatabaseSync(join(folder, "project.db"));
      try {
        db.prepare(
          "UPDATE template_field SET required=1,status='filled',value_json=?,image_ids_json=? WHERE id=?",
        ).run(JSON.stringify("已附"), JSON.stringify(ids), field.id);
      } finally {
        db.close();
      }
    };
    attach([asset, randomUUID()]);
    expect(
      current(folder).warnings.some(
        (w) => w.kind === "business" && w.message.includes("缺少可嵌入"),
      ),
    ).toBe(true);
    const partial = await buildBusinessFilledDraft(folder);
    expect(partial.filled).toBe(0);
    attach([asset]);
    const ready = current(folder);
    await publishDraftExport(folder, ready.reviewKey);
    const snapshot = (await readDraftExportPage(folder)).latest!.id;
    const bytes = readFileSync(await verifiedDraftExportPath(folder, snapshot));
    expect(
      (await JSZip.loadAsync(bytes)).file(/word\/media\/fullbook-/),
    ).toHaveLength(1);
    configureLibraryPath(null);
    expect(current(folder).reviewKey).not.toBe(ready.reviewKey);
    expect(await renderFrozenDraftExport(folder, snapshot)).toEqual(bytes);
  } finally {
    configureLibraryPath(null);
    project.cleanup();
  }
});
