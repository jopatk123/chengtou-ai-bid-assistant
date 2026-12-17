import { describe, expect, it } from "vitest";
import { STEP_KEYS, stepsForMode } from "@chengtou/contracts";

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

  it("独立商务标保留投标模板，共七步", () => {
    expect(stepsForMode("business")).toContain("template");
    expect(stepsForMode("business")).toHaveLength(7);
  });
});
