import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import type { PlanFigureMethod, SectionPlanInput } from "@chengtou/contracts";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { listProjectAssets } from "../../apps/desktop/src/main/modules/writing/assets";
import {
  prepareWritingProject,
  saveFigurePlan,
  sendModelBody,
} from "./support/writing-project";

const mermaidFigure = [
  "图：巡检路线示意",
  "生成：mermaid",
  "尺寸：wide",
  "适应：contain",
  "提示：graph TD; A[巡检]-->B[复核];",
].join("\n");
const imageFigure = [
  "图：厂区鸟瞰",
  "生成：ai_image",
  "尺寸：square",
  "适应：cover",
  "提示：主体：厂区；构图：鸟瞰；场景：白天；光线：自然光；风格：写实；细节：清晰；禁止：文字水印",
].join("\n");

/** 发送一份回复并返回运行结果；`plan` 缺省时沿用样本计划（不配图）。 */
async function send(
  project: Awaited<ReturnType<typeof prepareWritingProject>>,
  chapterId: string,
  body: string,
  plan?: {
    methods?: ("mermaid" | "ai_image" | "html_image")[];
    quota?: number;
  },
) {
  if (plan)
    saveFigurePlan(
      project,
      chapterId,
      plan.methods ?? ["mermaid"],
      plan.quota ?? 2,
    );
  const { result } = await sendModelBody(project, chapterId, body);
  return result;
}

test("计划未开配图时，回复里的配图块被拒绝", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    expect(
      await send(
        project,
        chapterId,
        ["见下图。", "", mermaidFigure].join("\n"),
      ),
    ).toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        failure: { phase: "output", reason: "figure_unplanned" },
      },
    });
  } finally {
    project.cleanup();
  }
});

test("计划允许的方式和数量内，配图块被接受并绑定为待生成资源", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    saveFigurePlan(project, chapterId, ["mermaid", "ai_image"], 2);
    const { result, adopt } = await sendModelBody(
      project,
      chapterId,
      ["见下图。", "", mermaidFigure, "", imageFigure].join("\n"),
    );
    expect(result).toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });
    adopt();
    expect(
      listProjectAssets(project.folder, { nodeId: chapterId }).map(
        ({ kind, prompt }) => ({ kind, prompt }),
      ),
    ).toEqual([
      { kind: "mermaid", prompt: "graph TD; A[巡检]-->B[复核];" },
      {
        kind: "ai_image",
        prompt:
          "主体：厂区；构图：鸟瞰；场景：白天；光线：自然光；风格：写实；细节：清晰；禁止：文字水印",
      },
    ]);
  } finally {
    project.cleanup();
  }
});

test("计划未允许的生成方式和超过上限的数量被拒绝", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    expect(
      await send(project, chapterId, ["见下图。", "", imageFigure].join("\n"), {
        methods: ["mermaid"],
        quota: 2,
      }),
    ).toMatchObject({
      run: { failure: { phase: "output", reason: "figure_method" } },
    });
    expect(
      await send(
        project,
        chapterId,
        ["见下图。", "", mermaidFigure, "", imageFigure].join("\n"),
        { methods: ["mermaid", "ai_image"], quota: 1 },
      ),
    ).toMatchObject({
      run: { failure: { phase: "output", reason: "figure_quota" } },
    });
  } finally {
    project.cleanup();
  }
});

test("保存计划时配图方式与数量不合法即拒绝，未开配图时一律清零", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const state = readSectionWritingPlan(project.folder, chapterId);
    if (state.review.status !== "ready" || !state.saved)
      throw new Error("样本计划应已保存");
    const { basisKey } = state.review;
    const savedPlan = state.saved;
    const base = savedPlan.plan;
    const save = (plan: SectionPlanInput) =>
      saveSectionWritingPlan(project.folder, chapterId, {
        basisKey,
        expectedPlanId: savedPlan.id,
        plan,
      });

    expect(() =>
      save({ ...base, wantsImage: true, figureMethods: [], figureQuota: 2 }),
    ).toThrow("至少选择一种生成方式");
    expect(() =>
      save({
        ...base,
        wantsImage: true,
        figureMethods: ["mermaid"],
        figureQuota: 0,
      }),
    ).toThrow("1 至 4");
    expect(() =>
      save({
        ...base,
        wantsImage: true,
        figureMethods: ["mermaid"],
        figureQuota: 5,
      }),
    ).toThrow("1 至 4");
    expect(() =>
      save({
        ...base,
        wantsImage: true,
        figureMethods: ["original"] as unknown as PlanFigureMethod[],
        figureQuota: 1,
      }),
    ).toThrow("配图生成方式无效");
    // 方式重复也无效。
    expect(() =>
      save({
        ...base,
        wantsImage: true,
        figureMethods: ["mermaid", "mermaid"],
        figureQuota: 1,
      }),
    ).toThrow("配图生成方式无效");

    const saved = save({
      ...base,
      wantsImage: false,
      figureMethods: ["mermaid"],
      figureQuota: 3,
    });
    expect(saved.plan).toMatchObject({
      wantsImage: false,
      figureMethods: [],
      figureQuota: 0,
    });
    // 不带配图字段的旧调用方：按默认方式补齐。
    const legacy = save({
      ...base,
      wantsImage: true,
      figureMethods: undefined,
      figureQuota: undefined,
    } as unknown as SectionPlanInput);
    expect(legacy.plan).toMatchObject({
      wantsImage: true,
      figureMethods: ["mermaid"],
      figureQuota: 1,
    });
  } finally {
    project.cleanup();
  }
});

test("旧计划没有配图与知识字段时读出默认方式和每千字一张的配额", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    const state = readSectionWritingPlan(project.folder, chapterId);
    if (!state.saved) throw new Error("样本计划应已保存");
    const { id, plan } = state.saved;
    const legacy = {
      focus: plan.focus,
      targetWords: 2600,
      wantsTable: true,
      wantsImage: true,
    };
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
      db.prepare("UPDATE section_writing_plan SET plan_json=? WHERE id=?").run(
        JSON.stringify(legacy),
        id,
      );
      db.exec("COMMIT");
    } finally {
      db.close();
    }

    expect(
      readSectionWritingPlan(project.folder, chapterId).saved?.plan,
    ).toEqual({
      ...legacy,
      knowledgeIds: [],
      figureMethods: ["mermaid"],
      figureQuota: 3,
    });
  } finally {
    project.cleanup();
  }
});
