import { describe, expect, it } from "vitest";
import {
  nextStepForMode,
  resolveStepForMode,
  STEP_KEYS,
  STEP_LABELS,
  stepsForMode,
} from "@chengtou/contracts";

describe("模式与步骤", () => {
  it("完整投标包含全部七步", () => {
    expect(stepsForMode("full")).toEqual(STEP_KEYS);
  });

  it("独立技术标跳过投标模板，共六步", () => {
    expect(stepsForMode("technical")).toEqual([
      "import",
      "analysis",
      "outline",
      "facts",
      "writing",
      "export",
    ]);
  });

  it("独立商务标跳过目录编制，从解析到投标模板，共六步", () => {
    expect(stepsForMode("business")).toEqual([
      "import",
      "analysis",
      "template",
      "facts",
      "writing",
      "export",
    ]);
    expect(nextStepForMode("business", "analysis")).toBe("template");
    expect(nextStepForMode("full", "analysis")).toBe("outline");
    expect(
      `确认并进入${STEP_LABELS[nextStepForMode("business", "analysis")!]}`,
    ).toBe("确认并进入投标模板");
  });

  it("独立商务标旧项目 lastStep 或地址栏停在目录时回退到解析", () => {
    expect(resolveStepForMode("business", "outline", "outline")).toBe(
      "analysis",
    );
    expect(resolveStepForMode("business", "outline", "import")).toBe(
      "analysis",
    );
    expect(resolveStepForMode("business", undefined, "outline")).toBe(
      "analysis",
    );
    expect(resolveStepForMode("business", undefined, "facts")).toBe("facts");
    expect(resolveStepForMode("business", "template")).toBe("template");
    expect(resolveStepForMode("full", "outline")).toBe("outline");
  });
});
