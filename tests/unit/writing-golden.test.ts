import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { readSectionDraft } from "../../apps/desktop/src/main/modules/writing/section-draft";
import { validateSectionHtml } from "../../apps/desktop/src/main/infra/content/section-html";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import {
  prepareWritingProject,
  runModelBody,
} from "../integration/support/writing-project";

/**
 * 写作 golden 测试（M1-05-11）：固定的计划、固定的回复走完整条单节链路，
 * 产出的受限 HTML 与 `tests/golden/writing-section.html` 逐字比对，并通过独立校验。
 * 有意调整转换器、计划口径或版面约定时，同步更新这份样本并在提交信息里说明原因。
 */
const golden = readFileSync(
  resolve("tests/golden/writing-section.html"),
  "utf8",
).trimEnd();

/** 章节编号与图片资源都是每次运行新生成的，比对前换成固定占位。 */
function normalize(html: string): string {
  return html
    .replaceAll(/model-[0-9a-f]{24}/g, "model-PREFIX")
    .replaceAll(
      /data-yb-asset-ref="[0-9a-f-]{36}"/g,
      'data-yb-asset-ref="ASSET"',
    )
    .trimEnd();
}

const markdown = [
  "本工点 **安全交底** 与 *复核*，服务期限为十二个月。",
  "",
  "- 台账",
  "- 报告",
  "",
  "表：巡检记录",
  "| 环节 | 内容 |",
  "| --- | --- |",
  "| 巡检 | 核对记录 |",
  "",
  "图：巡检与复核流程",
  "生成：mermaid",
  "尺寸：wide",
  "适应：contain",
  "提示：graph TD; A[巡检]-->B[复核];",
  "",
  "巡检记录由复核人核对后归档。",
].join("\n");

test("固定材料与固定回复产出稳定的受限 HTML", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterA] = project.chapters;
    const state = readSectionWritingPlan(project.folder, chapterA);
    if (state.review.status !== "ready" || !state.saved)
      throw new Error("样本计划应已保存");
    saveSectionWritingPlan(project.folder, chapterA, {
      basisKey: state.review.basisKey,
      expectedPlanId: state.saved.id,
      plan: {
        ...state.saved.plan,
        wantsTable: true,
        wantsImage: true,
        figureMethods: ["mermaid"],
        figureQuota: 1,
      },
    });

    const run = await runModelBody(project, chapterA, markdown);
    run.adopt();

    const draft = readSectionDraft(project.folder, chapterA);
    if (draft.adopted?.body.contentHtml === undefined)
      throw new Error("采用后应有受限 HTML");
    expect(normalize(draft.adopted.body.contentHtml)).toBe(golden);
    // 图片资源编号由程序绑定，样本里只保留占位，实际正文必须已绑定。
    expect(draft.adopted.body.contentHtml).toMatch(
      /data-yb-asset-ref="[0-9a-f-]{36}"/,
    );

    const checked = validateSectionHtml(draft.adopted.body.contentHtml);
    if (!checked.ok) throw new Error("样本 HTML 应通过校验");
    expect(checked.blocks.map(({ kind }) => kind)).toEqual([
      "p",
      "ul",
      "table",
      "figure",
      "p",
    ]);
  } finally {
    project.cleanup();
  }
});
