import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  deleteProjectAsset,
  listProjectAssets,
  projectAssetPath,
  storeAssetBytes,
} from "../../apps/desktop/src/main/modules/writing/assets";
import {
  adoptModelSectionCandidate,
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/modules/writing/section-draft";
import {
  prepareWritingProject,
  runModelBody,
  saveFigurePlan,
  sendModelBody,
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
const MISSING_ASSET = "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f";

/** 已写明资源编号的配图块。 */
function referencedFigure(assetId: string) {
  return [...figureLines.slice(0, 4), `资源：${assetId}`, figureLines[4]].join(
    "\n",
  );
}

/** 合成 PNG：只含识别所需的签名和 IHDR。 */
function png(width: number, height: number) {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

test("采用模型候选时为未绑定的配图登记待生成资源，编号写回正文和 Markdown", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    saveFigurePlan(project, chapterId);
    const { adopt } = await runModelBody(
      project,
      chapterId,
      ["见下图。", "", ...figureLines, "", "以上。"].join("\n"),
    );
    const adopted = adopt();

    const assets = listProjectAssets(project.folder, { nodeId: chapterId });
    expect(assets).toHaveLength(1);
    const [asset] = assets;
    expect(asset).toMatchObject({
      kind: "mermaid",
      status: "pending",
      filePath: null,
      prompt: "graph TD; A[巡检]-->B[复核];",
    });
    expect(adopted.body.markdown).toBe(
      ["见下图。", "", ...figureLines, `资源：${asset.id}`, "", "以上。"].join(
        "\n",
      ),
    );
    expect(adopted.body.contentHtml).toContain(
      `<img data-yb-asset-ref="${asset.id}" alt="巡检路线示意">`,
    );
    expect(adopted.body.blocks).toContainEqual({
      kind: "figure",
      generation: "mermaid",
      size: "wide",
      fit: "contain",
      alt: "巡检路线示意",
      caption: "巡检路线示意",
      prompt: "graph TD; A[巡检]-->B[复核];",
      assetId: asset.id,
    });
    // 读取草稿得到同一份正文；再次采用同一候选不重复登记资源。
    expect(readSectionDraft(project.folder, chapterId).adopted?.body).toEqual(
      adopted.body,
    );
    expect(adopt()).toEqual(adopted);
    expect(listProjectAssets(project.folder)).toHaveLength(1);
  } finally {
    project.cleanup();
  }
});

test("模型自己写资源编号时候选被拒绝，不登记资源也不产生采用记录", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    saveFigurePlan(project, chapterId);
    const { result } = await sendModelBody(
      project,
      chapterId,
      ["见下图。", "", referencedFigure(MISSING_ASSET)].join("\n"),
    );
    expect(result).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "output", reason: "figure_bound" },
      },
    });
    expect(listProjectAssets(project.folder)).toEqual([]);
    expect(readSectionDraft(project.folder, chapterId).adopted).toBeNull();
  } finally {
    project.cleanup();
  }
});

test("保存编辑时为新增配图登记资源，正文未变时不重复登记", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const { adopt } = await runModelBody(project, chapterId, "见下图。");
    const adopted = adopt();
    expect(listProjectAssets(project.folder)).toEqual([]);

    const withFigures = saveSectionBodyEdit(project.folder, chapterId, {
      expectedBodyId: adopted.body.id,
      markdown: ["见下图。", "", ...figureLines, "", ...secondFigureLines].join(
        "\n",
      ),
    });
    const assets = listProjectAssets(project.folder, { nodeId: chapterId });
    expect(assets.map(({ kind, prompt }) => ({ kind, prompt }))).toEqual([
      { kind: "mermaid", prompt: "graph TD; A[巡检]-->B[复核];" },
      { kind: "ai_image", prompt: "厂区鸟瞰" },
    ]);
    expect(withFigures.body.markdown).toBe(
      [
        "见下图。",
        "",
        ...figureLines,
        `资源：${assets[0].id}`,
        "",
        ...secondFigureLines,
        `资源：${assets[1].id}`,
      ].join("\n"),
    );
    expect(
      withFigures.body.blocks
        ?.filter((block) => block.kind === "figure")
        .map((block) => block.assetId),
    ).toEqual([assets[0].id, assets[1].id]);

    // 原样再存一次：正文未变，不产生新版本，也不重复登记资源。
    const again = saveSectionBodyEdit(project.folder, chapterId, {
      expectedBodyId: withFigures.body.id,
      markdown: withFigures.body.markdown!,
    });
    expect(again.body.id).toBe(withFigures.body.id);
    expect(listProjectAssets(project.folder)).toHaveLength(2);
  } finally {
    project.cleanup();
  }
});

test("配图引用不存在的资源或资源类型不符时拒绝保存，不留下资源和新版本", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const { adopt } = await runModelBody(project, chapterId, "见下图。");
    const adopted = adopt();
    const save = (expectedBodyId: string, markdown: string) =>
      saveSectionBodyEdit(project.folder, chapterId, {
        expectedBodyId,
        markdown,
      });

    expect(() =>
      save(
        adopted.body.id,
        ["见下图。", "", referencedFigure(MISSING_ASSET)].join("\n"),
      ),
    ).toThrow("第 3 行：配图引用的资源不存在。");

    const bound = save(
      adopted.body.id,
      ["见下图。", "", ...figureLines].join("\n"),
    );
    const [asset] = listProjectAssets(project.folder);
    expect(() =>
      save(
        bound.body.id,
        bound.body.markdown!.replace("生成：mermaid", "生成：ai_image"),
      ),
    ).toThrow("第 3 行：配图引用的资源类型与生成方式不一致；");

    expect(listProjectAssets(project.folder)).toEqual([asset]);
    expect(readSectionDraft(project.folder, chapterId).adopted?.body.id).toBe(
      bound.body.id,
    );
  } finally {
    project.cleanup();
  }
});

test("编辑改写配图提示词时资源记下新提示词并回到待生成，旧图片随之移除", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const { adopt } = await runModelBody(project, chapterId, "见下图。");
    const adopted = adopt();
    const bound = saveSectionBodyEdit(project.folder, chapterId, {
      expectedBodyId: adopted.body.id,
      markdown: ["见下图。", "", ...figureLines].join("\n"),
    });
    const [asset] = listProjectAssets(project.folder);
    // 先让资源有一张图片，相当于已经生成过。
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
      storeAssetBytes(db, project.folder, asset.id, png(100, 100));
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    const path = projectAssetPath(project.folder, asset.id);

    // 提示词没变：原样保存不产生新版本，图片保留。
    const same = saveSectionBodyEdit(project.folder, chapterId, {
      expectedBodyId: bound.body.id,
      markdown: bound.body.markdown!,
    });
    expect(same.body.id).toBe(bound.body.id);
    expect(listProjectAssets(project.folder)[0]).toMatchObject({
      status: "ready",
      prompt: "graph TD; A[巡检]-->B[复核];",
    });
    expect(existsSync(path as string)).toBe(true);

    // 前一张已换提示词，后一张引用错误时，旧记录和文件必须一起保留。
    expect(() =>
      saveSectionBodyEdit(project.folder, chapterId, {
        expectedBodyId: bound.body.id,
        markdown:
          bound.body.markdown!.replace("B[复核]", "B[整改]") +
          "\n\n" +
          referencedFigure(MISSING_ASSET),
      }),
    ).toThrow("资源不存在");
    expect(projectAssetPath(project.folder, asset.id)).toBe(path);
    expect(listProjectAssets(project.folder)[0].status).toBe("ready");

    // 改提示词后保存：资源编号不变，记下新提示词并回到待生成，旧图片不再对应当前图意。
    const changed = saveSectionBodyEdit(project.folder, chapterId, {
      expectedBodyId: bound.body.id,
      markdown: bound.body.markdown!.replace("B[复核]", "B[整改]"),
    });
    expect(changed.body.id).not.toBe(bound.body.id);
    expect(changed.body.markdown).toContain(`资源：${asset.id}`);
    expect(listProjectAssets(project.folder)).toEqual([
      expect.objectContaining({
        id: asset.id,
        status: "pending",
        prompt: "graph TD; A[巡检]-->B[整改];",
        filePath: null,
        format: null,
        sha256: null,
        sizeBytes: 0,
        failure: null,
      }),
    ]);
    expect(existsSync(path as string)).toBe(false);
  } finally {
    project.cleanup();
  }
});

test("当前正文引用的资源不能删除；正文不再引用后可删除", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    saveFigurePlan(project, chapterId);
    const { adopt } = await runModelBody(
      project,
      chapterId,
      ["见下图。", "", ...figureLines].join("\n"),
    );
    const adopted = adopt();
    const [asset] = listProjectAssets(project.folder);

    expect(deleteProjectAsset(project.folder, asset.id)).toEqual({
      status: "referenced",
      references: 1,
    });
    expect(listProjectAssets(project.folder)).toEqual([asset]);

    // 手工编辑去掉配图：旧版本仍引用该资源，但当前正文不再引用。
    const edited = saveSectionBodyEdit(project.folder, chapterId, {
      expectedBodyId: adopted.body.id,
      markdown: "见下图。",
    });
    expect(edited.body.blocks).toEqual([
      { kind: "paragraph", text: "见下图。" },
    ]);
    expect(deleteProjectAsset(project.folder, asset.id)).toEqual({
      status: "deleted",
    });
    expect(listProjectAssets(project.folder)).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("两个小节引用同一资源时按引用数计数", async () => {
  const project = await prepareWritingProject();
  try {
    const [first, second] = project.chapters;
    saveFigurePlan(project, first);
    const firstBody = await runModelBody(
      project,
      first,
      ["见下图。", "", ...figureLines].join("\n"),
    );
    firstBody.adopt();
    const [asset] = listProjectAssets(project.folder, { nodeId: first });

    const secondBody = await runModelBody(project, second, "另见下图。");
    const adopted = secondBody.adopt();
    saveSectionBodyEdit(project.folder, second, {
      expectedBodyId: adopted.body.id,
      markdown: ["另见下图。", "", referencedFigure(asset.id)].join("\n"),
    });

    const current = readSectionDraft(project.folder, second).adopted!.body;
    expect(() =>
      saveSectionBodyEdit(project.folder, second, {
        expectedBodyId: current.id,
        markdown: current.markdown!.replace("复核", "整改"),
      }),
    ).toThrow("共用图片");
    expect(listProjectAssets(project.folder)).toEqual([asset]);
    expect(deleteProjectAsset(project.folder, asset.id)).toEqual({
      status: "referenced",
      references: 2,
    });
  } finally {
    project.cleanup();
  }
});

test("切换本地草稿并删除旧图后，再次采用模型正文重新绑定资源", async () => {
  const project = await prepareWritingProject();
  try {
    const [id] = project.chapters;
    const { folder } = project;
    saveFigurePlan(project, id);
    const { adopt, runId } = await runModelBody(
      project,
      id,
      ["巡检。", "", ...figureLines].join("\n"),
    );
    const first = adopt();
    const [old] = listProjectAssets(folder);
    const { review } = readSectionDraft(folder, id);
    if (review.status !== "ready") throw new Error("草稿应可用");
    const local = generateSectionCandidate(folder, id, review.basisKey);
    const other = adoptSectionCandidate(folder, id, local.id, first.body.id);
    expect(deleteProjectAsset(folder, old.id)).toEqual({ status: "deleted" });
    const restored = adoptModelSectionCandidate(folder, id, {
      candidateId: runId,
      expectedBodyId: other.body.id,
    });
    const [fresh] = listProjectAssets(folder);
    expect(fresh.id).not.toBe(old.id);
    expect(restored.body.markdown).toContain(fresh.id);
    expect(restored.body.contentHtml).toContain(fresh.id);
    expect(deleteProjectAsset(folder, fresh.id)).toEqual({
      status: "referenced",
      references: 1,
    });
  } finally {
    project.cleanup();
  }
});
