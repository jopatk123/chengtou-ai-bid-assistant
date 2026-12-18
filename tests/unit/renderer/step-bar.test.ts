import { describe, expect, it } from "vitest";
import type { StepKey, StepStatus } from "@chengtou/contracts";
import {
  locatePendingStep,
  resolvedStepStatus,
  stageAggregateStatus,
  STEP_BAR_STAGES,
  stepAccessibleName,
  stepStatusLabel,
  targetStepForStage,
  visibleStepsForStage,
} from "../../../apps/desktop/src/renderer/features/workbench/step-bar-model";

const craft = STEP_BAR_STAGES[1];
const statuses = (map: Partial<Record<StepKey, StepStatus>>) => {
  return (key: StepKey): StepStatus => map[key] ?? "not_started";
};

describe("步骤条三阶段", () => {
  it("主导航固定为导入、制作、检查三段，制作步骤按模式过滤", () => {
    expect(STEP_BAR_STAGES.map((stage) => stage.label)).toEqual([
      "导入文件",
      "制作标书",
      "检查与导出",
    ]);
    expect(visibleStepsForStage(craft, "full")).toEqual([
      "analysis",
      "outline",
      "template",
      "facts",
      "writing",
    ]);
    expect(visibleStepsForStage(craft, "technical")).toEqual([
      "analysis",
      "outline",
      "facts",
      "writing",
    ]);
    expect(visibleStepsForStage(craft, "business")).toEqual([
      "analysis",
      "template",
      "facts",
      "writing",
    ]);
    expect(visibleStepsForStage(craft, "technical")).not.toContain("template");
    expect(visibleStepsForStage(craft, "business")).not.toContain("outline");
  });
});

describe("步骤条状态与无障碍名称", () => {
  it("可访问名称保持完整步骤名加状态，目录沿用原条文案", () => {
    expect(stepAccessibleName("import", "未开始")).toBe("导入招标文件 未开始");
    expect(stepAccessibleName("analysis", "进行中")).toBe("招标解析 进行中");
    expect(stepAccessibleName("outline", "待生成")).toBe("目录编制 待生成");
    expect(stepAccessibleName("template", "已完成")).toBe("投标模板 已完成");
    expect(stepAccessibleName("facts", "待确认")).toBe("项目事实 待确认");
    expect(stepAccessibleName("writing", "进行中")).toBe("写作与回填 进行中");
    expect(stepAccessibleName("export", "已完成")).toBe("复核与导出 已完成");
    expect(
      stepStatusLabel("outline", "in_progress", {
        generating: true,
        steps: { analysis: "completed" },
      }),
    ).toBe("生成中");
    expect(
      stepStatusLabel("outline", "not_started", {
        steps: { analysis: "not_started" },
      }),
    ).toBe("待解析");
    expect(
      stepStatusLabel("outline", "not_started", {
        steps: { analysis: "completed" },
      }),
    ).toBe("待生成");
    expect(
      stepStatusLabel("outline", "in_progress", {
        blocking: 3,
        steps: { analysis: "completed" },
      }),
    ).toBe("3 项待处理");
    expect(
      resolvedStepStatus("outline", { outline: "not_started" }, true),
    ).toBe("in_progress");
  });
});

describe("步骤条待办定位", () => {
  it("待复核和待确认优先于进行中与未开始，同级保持主流程顺序", () => {
    expect(
      locatePendingStep(
        ["analysis", "outline", "facts", "writing"],
        statuses({
          analysis: "in_progress",
          outline: "awaiting_confirmation",
          facts: "stale",
        }),
      ),
    ).toBe("outline");
    expect(
      locatePendingStep(
        ["analysis", "outline", "facts"],
        statuses({ analysis: "completed", outline: "stale", facts: "stale" }),
      ),
    ).toBe("outline");
    expect(
      locatePendingStep(
        ["analysis", "facts", "writing"],
        statuses({ analysis: "completed", facts: "in_progress" }),
      ),
    ).toBe("facts");
    expect(
      locatePendingStep(
        ["analysis", "writing"],
        statuses({ analysis: "completed", writing: "completed" }),
      ),
    ).toBeUndefined();
  });

  it("点制作跳待办，导入导出各落唯一步骤", () => {
    expect(
      targetStepForStage(
        craft,
        "technical",
        statuses({
          analysis: "completed",
          outline: "awaiting_confirmation",
          facts: "not_started",
        }),
      ),
    ).toBe("outline");
    expect(targetStepForStage(STEP_BAR_STAGES[0], "full", statuses({}))).toBe(
      "import",
    );
    expect(
      targetStepForStage(STEP_BAR_STAGES[2], "business", statuses({})),
    ).toBe("export");
  });

  it("阶段汇总状态取最需处理的成员，全部完成才算完成", () => {
    const keys = ["analysis", "outline", "facts", "writing"] as const;
    expect(
      stageAggregateStatus(
        keys,
        statuses({ analysis: "completed", outline: "stale" }),
      ),
    ).toBe("stale");
    expect(
      stageAggregateStatus(
        keys,
        statuses({
          analysis: "completed",
          outline: "completed",
          facts: "completed",
          writing: "completed",
        }),
      ),
    ).toBe("completed");
    expect(
      stageAggregateStatus(keys, statuses({ analysis: "completed" })),
    ).toBe("in_progress");
  });
});
