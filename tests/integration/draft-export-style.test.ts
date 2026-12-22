import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { expect, test } from "vitest";
import {
  previewDraftExport,
  renderFrozenDraftExport,
} from "../../apps/desktop/src/main/modules/export/draft-export";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/modules/export/draft-export-file";
import { BUILTIN_STYLE_TEMPLATES } from "../../apps/desktop/src/main/modules/library/builtin-style-templates";
import {
  deleteLibraryStyleTemplate,
  saveLibraryStyleTemplate,
} from "../../apps/desktop/src/main/modules/library/style-templates";
import { prepareWritingProject, runModelBody } from "./support/writing-project";

const official = BUILTIN_STYLE_TEMPLATES[1];

/** 已采用一节正文的项目，加上一个独立资料库，供导出套用样式。 */
async function styledProject() {
  const project = await prepareWritingProject();
  const libraryRoot = mkdtempSync(join(tmpdir(), "chengtou-export-style-"));
  const libraryFile = join(libraryRoot, "library", "library.db");
  const { adopt } = await runModelBody(
    project,
    project.chapters[0],
    "巡检记录按月归档。",
  );
  adopt();
  return {
    folder: project.folder,
    libraryFile,
    option: { libraryFile, styleId: official.id },
    cleanup: () => {
      project.cleanup();
      rmSync(libraryRoot, { recursive: true, force: true });
    },
  };
}

test("导出套用样式模板并锁定配置；模板之后被修改或删除，快照重导仍逐字节一致", async () => {
  const sample = await styledProject();
  try {
    const created = saveLibraryStyleTemplate(sample.libraryFile, {
      style: { name: "导出样式", config: official.config },
    });
    if (created.status !== "saved") throw new Error("保存样式应成功");
    const option = {
      libraryFile: sample.libraryFile,
      styleId: created.style.id,
    };

    const page = await readDraftExportPage(sample.folder, option);
    if (page.review.status !== "ready") throw new Error("采用后应可导出");
    expect(page.review.snapshot.style).toMatchObject({
      templateId: created.style.id,
      name: "导出样式",
      version: 1,
      config: official.config,
    });

    await publishDraftExport(sample.folder, page.review.reviewKey, option);
    const saved = await readDraftExportPage(sample.folder, option);
    if (!saved.latest) throw new Error("导出后应有记录");
    expect(saved.latest.isCurrent).toBe(true);
    const path = await verifiedDraftExportPath(sample.folder, saved.latest.id);
    const published = readFileSync(path);

    const zip = await JSZip.loadAsync(published, { checkCRC32: true });
    const document = await zip.file("word/document.xml")!.async("string");
    expect(document).toContain(
      'w:top="2098" w:right="1474" w:bottom="1984" w:left="1587"',
    );
    expect(await zip.file("word/styles.xml")!.async("string")).toContain(
      'w:eastAsia="仿宋_GB2312"',
    );
    expect(await zip.file("word/footer1.xml")!.async("string")).toContain(
      "PAGE",
    );

    // 模板改小字号并改名，再删除；已冻结的快照重导不受影响。
    saveLibraryStyleTemplate(sample.libraryFile, {
      style: {
        id: created.style.id,
        name: "导出样式改",
        config: {
          ...official.config,
          body: { ...official.config.body, sizePt: 14 },
        },
      },
    });
    deleteLibraryStyleTemplate(sample.libraryFile, created.style.id);
    expect(
      await renderFrozenDraftExport(sample.folder, saved.latest.id, {
        publishing: true,
      }),
    ).toEqual(published);

    // 模板已删除：重新预检提示重选样式。
    const missing = await readDraftExportPage(sample.folder, option);
    expect(missing.review).toEqual({ status: "style_required" });
  } finally {
    sample.cleanup();
  }
});

test("换样式或改模板后预检指纹变化，旧预检不能直接导出", async () => {
  const sample = await styledProject();
  try {
    const officialPage = await readDraftExportPage(
      sample.folder,
      sample.option,
    );
    if (officialPage.review.status !== "ready")
      throw new Error("采用后应可导出");
    const other = await readDraftExportPage(sample.folder, {
      libraryFile: sample.libraryFile,
      styleId: BUILTIN_STYLE_TEMPLATES[0].id,
    });
    if (other.review.status !== "ready") throw new Error("采用后应可导出");
    const legacy = previewDraftExport(sample.folder);
    if (legacy.status !== "ready") throw new Error("采用后应可导出");

    expect(officialPage.review.reviewKey).not.toBe(other.review.reviewKey);
    expect(officialPage.review.reviewKey).not.toBe(legacy.reviewKey);
    expect(legacy.snapshot.style).toBeUndefined();

    await expect(
      publishDraftExport(sample.folder, officialPage.review.reviewKey, {
        libraryFile: sample.libraryFile,
        styleId: BUILTIN_STYLE_TEMPLATES[0].id,
      }),
    ).rejects.toThrow("导出依据已变化");
    await expect(
      publishDraftExport(sample.folder, officialPage.review.reviewKey, {
        libraryFile: sample.libraryFile,
        styleId: "已删除的模板",
      }),
    ).rejects.toThrow("样式模板不存在");

    // 不指定样式时沿用内置版式，历史调用方式不受影响。
    await publishDraftExport(sample.folder, legacy.reviewKey);
  } finally {
    sample.cleanup();
  }
});

test("依次导出甲、乙、甲，再次打开的是甲，两个快照都能核对", async () => {
  const sample = await styledProject();
  try {
    const publish = async (styleId: string) => {
      const option = { libraryFile: sample.libraryFile, styleId };
      const { review } = await readDraftExportPage(sample.folder, option);
      if (review.status !== "ready") throw new Error("应能预检");
      await publishDraftExport(sample.folder, review.reviewKey, option);
      const { latest } = await readDraftExportPage(sample.folder, option);
      expect(latest).toMatchObject({ isCurrent: true, fileStatus: "verified" });
      return latest!.id;
    };
    const a = await publish(official.id);
    const b = await publish(BUILTIN_STYLE_TEMPLATES[0].id);
    expect(b).not.toBe(a);
    expect(await publish(official.id)).toBe(a);
    for (const id of [a, b]) {
      const path = await verifiedDraftExportPath(sample.folder, id);
      expect(readFileSync(path)).toEqual(
        await renderFrozenDraftExport(sample.folder, id),
      );
    }
  } finally {
    sample.cleanup();
  }
});
