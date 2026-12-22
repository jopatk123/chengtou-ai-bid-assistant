import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import JSZip from "jszip";
import type { DraftExportReview } from "@chengtou/contracts";
import {
  freezeDraftExport,
  previewDraftExport,
  renderFrozenDraftExport,
} from "../../apps/desktop/src/main/modules/export/draft-export";
import {
  deleteProjectAsset,
  listProjectAssets,
  projectAssetPath,
  replaceProjectAsset,
} from "../../apps/desktop/src/main/modules/writing/assets";
import {
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "../../apps/desktop/src/main/modules/export/draft-export-file";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { saveSectionBodyEdit } from "../../apps/desktop/src/main/modules/writing/section-draft";
import {
  prepareWritingProject,
  runModelBody,
  saveFigurePlan,
} from "./support/writing-project";

const figureLines = [
  "图：巡检路线示意",
  "生成：mermaid",
  "尺寸：wide",
  "适应：contain",
  "提示：graph TD; A[巡检]-->B[复核];",
];
const secondFigureLines = [
  "图：厂区鸟瞰",
  "生成：ai_image",
  "尺寸：square",
  "适应：cover",
  "提示：厂区鸟瞰",
];
const PLACEHOLDER = "【待填写：图片无法导出】";

/** 只造出识别所需的头部字节。 */
function png(width: number, height: number) {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

function webp(width: number, height: number) {
  const bytes = Buffer.alloc(30);
  bytes.write("RIFF", 0, "ascii");
  bytes.write("WEBP", 8, "ascii");
  bytes.write("VP8X", 12, "ascii");
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return bytes;
}

/** 已采用正文里带两张配图的项目：两张资源都还是待生成。 */
async function projectWithFigures() {
  const project = await prepareWritingProject();
  const source = mkdtempSync(join(tmpdir(), "chengtou-export-assets-"));
  const [chapterId] = project.chapters;
  saveFigurePlan(project, chapterId);
  const { adopt } = await runModelBody(
    project,
    chapterId,
    ["见下图。", "", ...figureLines, "", ...secondFigureLines].join("\n"),
  );
  const adopted = adopt();
  const [first, second] = listProjectAssets(project.folder, {
    nodeId: chapterId,
  });
  return {
    project,
    chapterId,
    title: adopted.candidate.chapterTitle,
    bodyId: adopted.body.id,
    first,
    second,
    /** 把字节写成待替换的本地文件，返回路径。 */
    file: (name: string, bytes: Buffer) => {
      const path = join(source, name);
      writeFileSync(path, bytes);
      return path;
    },
    cleanup: () => {
      project.cleanup();
      rmSync(source, { recursive: true, force: true });
    },
  };
}

function readyReview(
  folder: string,
): Extract<DraftExportReview, { status: "ready" }> {
  const review = previewDraftExport(folder);
  if (review.status !== "ready") throw new Error("采用后应可导出");
  return review;
}

/** 用本地图片替换第一张配图的资源，返回替换后的记录。 */
function replaceFirst(
  sample: Awaited<ReturnType<typeof projectWithFigures>>,
  bytes: Buffer,
  name = "替换.png",
) {
  const result = replaceProjectAsset(
    sample.project.folder,
    sample.first.id,
    sample.file(name, bytes),
  );
  if (result.status !== "replaced") throw new Error("替换应成功");
  return result.asset;
}

async function openDocx(buffer: Buffer) {
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  return {
    zip,
    document: await zip.file("word/document.xml")!.async("string"),
    media: async (assetId: string) =>
      (await zip.file(`word/media/${assetId}.png`)?.async("nodebuffer")) ??
      null,
  };
}

test("预检锁定可嵌入的图片，按节列出无法导出的配图", async () => {
  const sample = await projectWithFigures();
  try {
    const { project, chapterId, title, first } = sample;
    const pending = readyReview(project.folder);
    expect(pending.snapshot.assets).toEqual([]);
    expect(pending.warnings).toEqual([
      { kind: "figure_unavailable", chapterId, title, figures: 2 },
    ]);

    const store = new ProjectStore(project.root);
    await publishDraftExport(project.folder, pending.reviewKey);
    expect(store.open(project.id)?.steps.export).toBe("completed");
    const stored = replaceFirst(sample, png(640, 480));
    expect(store.open(project.id)?.steps.export).toBe("stale");
    const ready = readyReview(project.folder);
    expect(ready.snapshot.assets).toEqual([
      { id: first.id, filePath: stored.filePath, sha256: stored.sha256 },
    ]);
    expect(ready.warnings).toEqual([
      { kind: "figure_unavailable", chapterId, title, figures: 1 },
    ]);
    expect(freezeDraftExport(project.folder, ready.reviewKey).snapshot).toEqual(
      ready.snapshot,
    );
  } finally {
    sample.cleanup();
  }
});

test("WebP 图片不能嵌入，仍按占位导出并告警", async () => {
  const sample = await projectWithFigures();
  try {
    const { project, chapterId, title } = sample;
    const stored = replaceFirst(sample, webp(320, 240), "替换.webp");
    expect(stored.format).toBe("webp");
    const review = readyReview(project.folder);
    expect(review.snapshot.assets).toEqual([]);
    expect(review.warnings).toEqual([
      { kind: "figure_unavailable", chapterId, title, figures: 2 },
    ]);
  } finally {
    sample.cleanup();
  }
});

test("导出的草稿内嵌已锁定的图片，其余配图写占位", async () => {
  const sample = await projectWithFigures();
  try {
    const { project, first } = sample;
    const image = png(640, 480);
    replaceFirst(sample, image);
    const frozen = freezeDraftExport(
      project.folder,
      readyReview(project.folder).reviewKey,
    );

    const { zip, document, media } = await openDocx(
      await renderFrozenDraftExport(project.folder, frozen.id),
    );
    expect(await media(first.id)).toEqual(image);
    expect(document.match(/<w:drawing>/g)).toHaveLength(1);
    expect(document).toContain('<a:blip r:embed="rId2"/>');
    expect(document.match(new RegExp(PLACEHOLDER, "g"))).toHaveLength(1);
    expect(document).toContain("巡检路线示意");
    expect(document).toContain("厂区鸟瞰");
    expect(await zip.file("[Content_Types].xml")!.async("string")).toContain(
      '<Default Extension="png" ContentType="image/png"/>',
    );
  } finally {
    sample.cleanup();
  }
});

test("替换图片后旧快照仍按当时的图片重导，新预检锁定新文件", async () => {
  const sample = await projectWithFigures();
  try {
    const { project, first } = sample;
    const before = png(640, 480);
    replaceFirst(sample, before);
    const firstPath = projectAssetPath(project.folder, first.id);
    const oldReview = readyReview(project.folder);
    const old = freezeDraftExport(project.folder, oldReview.reviewKey);

    const after = png(100, 50);
    const replaced = replaceFirst(sample, after, "新版.png");
    expect(replaced.filePath).not.toBe(firstPath);
    // 旧文件被旧快照锁定，替换后仍在。
    expect(existsSync(firstPath as string)).toBe(true);

    const oldDocx = await openDocx(
      await renderFrozenDraftExport(project.folder, old.id),
    );
    expect(await oldDocx.media(first.id)).toEqual(before);

    const review = readyReview(project.folder);
    expect(review.reviewKey).not.toBe(oldReview.reviewKey);
    expect(review.snapshot.assets).toEqual([
      { id: first.id, filePath: replaced.filePath, sha256: replaced.sha256 },
    ]);
    const current = freezeDraftExport(project.folder, review.reviewKey);
    expect(current.id).not.toBe(old.id);
    const newDocx = await openDocx(
      await renderFrozenDraftExport(project.folder, current.id),
    );
    expect(await newDocx.media(first.id)).toEqual(after);
  } finally {
    sample.cleanup();
  }
});

test("资源删除后旧快照仍能按当时的图片重导", async () => {
  const sample = await projectWithFigures();
  try {
    const { project, first, bodyId } = sample;
    const image = png(640, 480);
    replaceFirst(sample, image);
    const frozen = freezeDraftExport(
      project.folder,
      readyReview(project.folder).reviewKey,
    );
    const lockedPath = projectAssetPath(project.folder, first.id);

    // 正文去掉配图后资源不再被引用，可以删除；文件留给旧快照。
    saveSectionBodyEdit(project.folder, sample.chapterId, {
      expectedBodyId: bodyId,
      markdown: "见下图。",
    });
    expect(deleteProjectAsset(project.folder, first.id)).toEqual({
      status: "deleted",
    });
    expect(listProjectAssets(project.folder)).toEqual([sample.second]);
    expect(existsSync(lockedPath as string)).toBe(true);

    const docx = await openDocx(
      await renderFrozenDraftExport(project.folder, frozen.id),
    );
    expect(await docx.media(first.id)).toEqual(image);
    expect(readyReview(project.folder).snapshot.assets).toEqual([]);
  } finally {
    sample.cleanup();
  }
});

test("文件内容被改动后，重导和预检都按缺图处理", async () => {
  const sample = await projectWithFigures();
  try {
    const { project, chapterId, title, first } = sample;
    replaceFirst(sample, png(640, 480));
    const frozen = freezeDraftExport(
      project.folder,
      readyReview(project.folder).reviewKey,
    );

    writeFileSync(
      projectAssetPath(project.folder, first.id) as string,
      png(10, 10),
    );
    await expect(
      renderFrozenDraftExport(project.folder, frozen.id, { publishing: true }),
    ).rejects.toThrow("已锁定的图片发生变化");
    const docx = await openDocx(
      await renderFrozenDraftExport(project.folder, frozen.id),
    );
    expect(await docx.media(first.id)).toBeNull();
    expect(docx.document.match(new RegExp(PLACEHOLDER, "g"))).toHaveLength(2);
    expect(docx.document).not.toContain("<w:drawing>");

    const review = readyReview(project.folder);
    expect(review.snapshot.assets).toEqual([]);
    expect(review.warnings).toEqual([
      { kind: "figure_unavailable", chapterId, title, figures: 2 },
    ]);
  } finally {
    sample.cleanup();
  }
});

test("桌面保存的 Word 与快照重导逐字节一致，只有缺图写占位", async () => {
  const sample = await projectWithFigures();
  try {
    const {
      project: { folder },
      first,
    } = sample;
    const image = png(640, 480);
    replaceFirst(sample, image);
    const { reviewKey } = readyReview(folder);
    await publishDraftExport(folder, reviewKey);
    const { latest } = await readDraftExportPage(folder);
    expect(latest).toMatchObject({ isCurrent: true, fileStatus: "verified" });
    const path = await verifiedDraftExportPath(folder, latest!.id);
    const saved = readFileSync(path);
    const docx = await openDocx(saved);
    expect(await docx.media(first.id)).toEqual(image);
    expect(docx.document.match(new RegExp(PLACEHOLDER, "g"))).toHaveLength(1);
    expect(
      saved.equals(await renderFrozenDraftExport(folder, latest!.id)),
    ).toBe(true);
    rmSync(path);
    await publishDraftExport(folder, reviewKey);
    expect(readFileSync(path).equals(saved)).toBe(true);
  } finally {
    sample.cleanup();
  }
});

test("复制后脱离原项目仍能用快照恢复替换前的配图", async () => {
  const sample = await projectWithFigures();
  try {
    const { project, first } = sample;
    const store = new ProjectStore(project.root);
    const image = png(640, 480);
    replaceFirst(sample, image);
    const frozen = freezeDraftExport(
      project.folder,
      readyReview(project.folder).reviewKey,
    );
    replaceFirst(sample, png(80, 60));
    const copy = store.projectFolder(store.copy(project.id).id);
    rmSync(project.folder, { recursive: true, force: true });
    const docx = await openDocx(await renderFrozenDraftExport(copy, frozen.id));
    expect(await docx.media(first.id)).toEqual(image);
    expect(listProjectAssets(copy)[0].width).toBe(80);
  } finally {
    sample.cleanup();
  }
});
