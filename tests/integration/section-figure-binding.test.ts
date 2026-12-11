import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import {
  deleteProjectAsset,
  listProjectAssets,
} from "../../apps/desktop/src/main/modules/writing/assets";
import { readSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import {
  adoptModelSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/section-draft";
import { prepareWritingProject, reply } from "./support/writing-project";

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

type Project = Awaited<ReturnType<typeof prepareWritingProject>>;

/** 跑一次单节写作，返回可重复调用的采用入口。 */
async function runModelBody(
  project: Project,
  chapterId: string,
  markdown: string,
) {
  const material = readSectionModelMaterial(project.folder, chapterId);
  if (material.status !== "ready") throw new Error("样本材料应可准备");
  const send = vi.fn<typeof completeText>().mockResolvedValue(reply(markdown));
  const runner = new SectionModelRunner(project.config, send);
  const runId = randomUUID();
  await expect(
    runner.generate(project.folder, chapterId, {
      runId,
      reviewKey: material.reviewKey,
      settingsRevision: project.settingsRevision,
    }),
  ).resolves.toMatchObject({ status: "stored", run: { status: "completed" } });
  return () =>
    adoptModelSectionCandidate(project.folder, chapterId, {
      candidateId: runId,
      expectedBodyId: null,
    });
}

test("采用模型候选时为未绑定的配图登记待生成资源，编号写回正文和 Markdown", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const adopt = await runModelBody(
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

test("模型候选写了不存在的资源编号时拒绝采用，不登记资源也不产生采用记录", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const adopt = await runModelBody(
      project,
      chapterId,
      ["见下图。", "", referencedFigure(MISSING_ASSET)].join("\n"),
    );
    expect(() => adopt()).toThrow("第 3 行：配图引用的资源不存在。");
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
    const adopt = await runModelBody(project, chapterId, "见下图。");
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
    const adopt = await runModelBody(project, chapterId, "见下图。");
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
    ).toThrow("第 3 行：配图引用的资源类型与生成方式不一致。");

    expect(listProjectAssets(project.folder)).toEqual([asset]);
    expect(readSectionDraft(project.folder, chapterId).adopted?.body.id).toBe(
      bound.body.id,
    );
  } finally {
    project.cleanup();
  }
});

test("当前正文引用的资源不能删除；正文不再引用后可删除", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const adopt = await runModelBody(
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
    const adoptFirst = await runModelBody(
      project,
      first,
      ["见下图。", "", ...figureLines].join("\n"),
    );
    adoptFirst();
    const [asset] = listProjectAssets(project.folder, { nodeId: first });

    const adoptSecond = await runModelBody(project, second, "另见下图。");
    const adopted = adoptSecond();
    saveSectionBodyEdit(project.folder, second, {
      expectedBodyId: adopted.body.id,
      markdown: ["另见下图。", "", referencedFigure(asset.id)].join("\n"),
    });

    expect(deleteProjectAsset(project.folder, asset.id)).toEqual({
      status: "referenced",
      references: 2,
    });
  } finally {
    project.cleanup();
  }
});
