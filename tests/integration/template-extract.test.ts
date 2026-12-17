import { configureLibraryPath } from "../../apps/desktop/src/main/modules/library/library-location";
import { confirmTemplate } from "../../apps/desktop/src/main/modules/template/template-field-edit";
import { prepareBusinessFillMaterial } from "../../apps/desktop/src/main/modules/business/business-fill-material";
import { prepareClassifyMaterial } from "../../apps/desktop/src/main/modules/template/template-classify-material";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { extractBlocks } from "../../apps/desktop/src/main/infra/content/docx-blocks";
import { findBidFormatRange } from "../../apps/desktop/src/main/modules/template/template-docx-slice";
import {
  extractTemplateFromDocxFile,
  extractTemplateFromTender,
} from "../../apps/desktop/src/main/modules/template/template-extract";
import { readTemplateSummary } from "../../apps/desktop/src/main/modules/template/template-read";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { writeTemplateDraft } from "./support/template-draft";

const sample = resolve(
  "测试项目/10.10【定稿】福州海关缉私局海水上新型洞察感知技术服务项目招标文件-金丰.docx",
);

test("从合成底稿识别不到格式章时抽章失败", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-extract-"));
  try {
    const store = new ProjectStore(root);
    const { id } = store.create("抽章失败", undefined, "full");
    const folder = join(root, id);
    const draft = join(root, "无格式章.docx");
    await writeTemplateDraft(draft, ["项目名称"]);
    await expect(extractTemplateFromDocxFile(folder, draft)).rejects.toThrow(
      /投标文件格式/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test.skipIf(!existsSync(sample) || process.env.BID_SKIP_SAMPLE === "1")(
  "S1 招标文件可抽出投标文件格式章并建成模版",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "bid-extract-s1-"));
    try {
      const store = new ProjectStore(root);
      const { id } = store.create("S1抽章", undefined, "full");
      const folder = join(root, id);
      const range = findBidFormatRange(
        await extractBlocks(readFileSync(sample)),
      );
      expect(range?.title).toContain("投标文件格式");
      expect(range!.startBlock).toBeGreaterThan(100);

      const template = await extractTemplateFromDocxFile(folder, sample);
      expect(template.blockCount).toBeGreaterThan(100);
      expect(
        template.chapters.some((chapter) =>
          /投标文件格式|投标函|开标一览|封面与前置/.test(chapter.title),
        ),
      ).toBe(true);
      expect(readTemplateSummary(folder)?.version).toBe(1);
      expect(template.fields.length).toBeGreaterThan(0);
      configureLibraryPath(join(root, "library.db"));
      try {
        expect(prepareClassifyMaterial(template, folder).status).toBe("ready");
        confirmTemplate(folder);
        expect(prepareBusinessFillMaterial(folder).status).toBe("ready");
      } finally {
        configureLibraryPath(null);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

test("多份原件先选来源，自动抽章重入保留现有模板", async () => {
  const root = mkdtempSync(join(tmpdir(), "bid-extract-choice-"));
  try {
    const { id } = new ProjectStore(root).create("选择原件", undefined, "full");
    const folder = join(root, id);
    const db = new DatabaseSync(join(folder, "project.db"));
    try {
      for (const key of ["a", "b"]) {
        const name = key + ".docx";
        await writeTemplateDraft(
          join(folder, name),
          [],
          [{ heading: "第七章 投标文件格式", labels: ["项目名称"] }],
        );
        db.prepare(
          "INSERT INTO source_file(id,original_name,stored_path,size_bytes,sha256,imported_at) VALUES (?,?,?,1,?,?)",
        ).run(key, name, name, key, new Date().toISOString());
      }
    } finally {
      db.close();
    }
    const result = await extractTemplateFromTender(folder, { automatic: true });
    expect(result.status).toBe("choose");
    expect(readTemplateSummary(folder)).toBeNull();
    const options = { automatic: true, sourceId: "b" };
    await Promise.all([
      extractTemplateFromTender(folder, options),
      extractTemplateFromTender(folder, options),
    ]);
    expect(readTemplateSummary(folder)).toMatchObject({
      version: 1,
      sourceKind: "tender",
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
