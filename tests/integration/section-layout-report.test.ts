import { expect, test } from "vitest";
import { readSectionLayoutReport } from "../../apps/desktop/src/main/modules/writing/section-layout-report";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { prepareWritingProject, runModelBody } from "./support/writing-project";

test("版式报告按已采用正文给出提示，未采用时不下结论", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterA] = project.chapters;
    expect(readSectionLayoutReport(project.folder, chapterA)).toEqual({
      status: "no_body",
    });

    // 表格要先进计划，否则候选会按「计划未要求表格」被拒。
    const state = readSectionWritingPlan(project.folder, chapterA);
    if (state.review.status !== "ready" || !state.saved)
      throw new Error("样本计划应已保存");
    saveSectionWritingPlan(project.folder, chapterA, {
      basisKey: state.review.basisKey,
      expectedPlanId: state.saved.id,
      plan: { ...state.saved.plan, wantsTable: true },
    });

    const header = Array.from({ length: 9 }, (_, i) => "列" + (i + 1));
    const markdown = [
      "巡".repeat(600),
      "",
      "表：宽表",
      "| " + header.join(" | ") + " |",
      "| " + header.map(() => "---").join(" | ") + " |",
      "| " + header.map(() => "值").join(" | ") + " |",
    ].join("\n");
    const run = await runModelBody(project, chapterA, markdown);
    run.adopt();

    const report = readSectionLayoutReport(project.folder, chapterA);
    if (report.status !== "ready") throw new Error("采用正文后应出版式报告");
    expect(report.chapterTitle).toBe("巡检实施方案");
    expect(report.needsReview).toBe(false);
    expect(report.blocks).toBe(2);
    expect(report.issues.map(({ code, count }) => ({ code, count }))).toEqual([
      { code: "paragraph_too_long", count: 1 },
      { code: "table_too_wide", count: 1 },
    ]);
  } finally {
    project.cleanup();
  }
});
