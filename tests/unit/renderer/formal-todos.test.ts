import { describe, expect, test } from "vitest";
import { stepsForMode } from "@chengtou/contracts";
import { formalTodos } from "../../../apps/desktop/src/renderer/features/workbench/automation/formalTodos";

describe("正式工作台精简待办", () => {
  test("完整投标按 stepsForMode 顺序列出待确认与需复核", () => {
    expect(stepsForMode("full")).toContain("outline");
    expect(stepsForMode("full")).toContain("template");
    expect(
      formalTodos({
        mode: "full",
        steps: {
          import: "stale",
          analysis: "awaiting_confirmation",
          outline: "completed",
          template: "stale",
          facts: "completed",
          writing: "completed",
          export: "completed",
        },
      }).map(({ id, step, title }) => [id, step, title]),
    ).toEqual([
      ["formal-stale-import", "import", "导入招标文件需复核"],
      ["formal-confirm-analysis", "analysis", "招标解析待确认"],
      ["formal-stale-template", "template", "投标模板需复核"],
    ]);
  });

  test("独立技术标不含投标模板，即使模板步骤有状态", () => {
    expect(stepsForMode("technical")).toContain("outline");
    expect(stepsForMode("technical")).not.toContain("template");
    expect(
      formalTodos({
        mode: "technical",
        steps: {
          import: "completed",
          analysis: "completed",
          outline: "awaiting_confirmation",
          template: "stale",
          facts: "not_started",
          writing: "not_started",
          export: "not_started",
        },
      }).map(({ step, title }) => [step, title]),
    ).toEqual([
      ["outline", "目录编制待确认"],
      ["facts", "前往项目事实"],
    ]);
  });

  test("独立商务标不含目录，也不把未覆盖评分算进待办", () => {
    expect(stepsForMode("business")).not.toContain("outline");
    expect(
      formalTodos({
        mode: "business",
        blockingScoreCount: 4,
        steps: {
          import: "completed",
          analysis: "awaiting_confirmation",
          outline: "awaiting_confirmation",
          template: "not_started",
          facts: "not_started",
          writing: "not_started",
          export: "not_started",
        },
      }).map(({ step, title }) => [step, title]),
    ).toEqual([
      ["analysis", "招标解析待确认"],
      ["template", "前往投标模板"],
    ]);
  });

  test("只保留第一个未完成缺口，后续未开始不重复列出", () => {
    expect(
      formalTodos({
        mode: "technical",
        steps: {
          import: "completed",
          analysis: "in_progress",
          outline: "not_started",
          facts: "not_started",
        },
      }).map(({ title, step }) => [step, title]),
    ).toEqual([["analysis", "继续招标解析"]]);
  });

  test("目录未覆盖评分仅出现在含目录的模式", () => {
    expect(
      formalTodos({
        mode: "full",
        blockingScoreCount: 2,
        steps: {
          import: "completed",
          analysis: "completed",
          outline: "in_progress",
        },
      }).map(({ id, title }) => [id, title]),
    ).toEqual([
      ["formal-next-outline", "继续目录编制"],
      ["formal-outline-uncovered", "2 项技术评分未覆盖"],
    ]);
    expect(
      formalTodos({
        mode: "business",
        blockingScoreCount: 2,
        steps: {
          import: "completed",
          analysis: "completed",
          template: "completed",
        },
      }),
    ).toEqual([
      expect.objectContaining({ step: "facts", title: "前往项目事实" }),
    ]);
  });

  test("独立商务标写作完成后才出现检查与导出待办", () => {
    expect(
      formalTodos({
        mode: "business",
        steps: {
          import: "completed",
          analysis: "completed",
          template: "completed",
          facts: "completed",
          writing: "in_progress",
          export: "not_started",
        },
      }).map(({ step, title }) => [step, title]),
    ).toEqual([["writing", "继续写作与回填"]]);
    expect(
      formalTodos({
        mode: "business",
        steps: {
          import: "completed",
          analysis: "completed",
          template: "completed",
          facts: "completed",
          writing: "completed",
          export: "not_started",
        },
      }).map(({ step, title }) => [step, title]),
    ).toEqual([["export", "前往复核与导出"]]);
    expect(
      formalTodos({
        mode: "business",
        steps: {
          import: "completed",
          analysis: "completed",
          template: "completed",
          facts: "completed",
          writing: "completed",
          export: "completed",
        },
      }),
    ).toEqual([]);
  });

  test("全部完成后没有待办，缺省步骤视为未开始", () => {
    expect(
      formalTodos({
        mode: "technical",
        steps: {
          import: "completed",
          analysis: "completed",
          outline: "completed",
          facts: "completed",
          writing: "completed",
          export: "completed",
        },
      }),
    ).toEqual([]);
    expect(
      formalTodos({ mode: "full", steps: {} }).map(({ step, title }) => [
        step,
        title,
      ]),
    ).toEqual([["import", "前往导入招标文件"]]);
  });
});
