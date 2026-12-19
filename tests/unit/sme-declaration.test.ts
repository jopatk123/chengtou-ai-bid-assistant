import { annualValue } from "../../apps/desktop/src/main/modules/business/sme-declaration";
import { expect, test } from "vitest";
test("声明函按指定年度、人数和万元单位取值，不直接采用某月社保人数", () => {
  expect(annualValue("3,860 万元（2024 年度）", 2024)).toBe("3860");
  expect(annualValue("12500.25 元（2024 年末）", 2024)).toBe("1.250025");
  expect(
    annualValue("42人（2025年8月社保缴纳人数）", 2024, true),
  ).toBeUndefined();
  expect(annualValue("42人（2024年度）", 2024, true)).toBe("42");
  expect(annualValue("42人（2024年度）", 2024)).toBeUndefined();
  expect(annualValue("42人", undefined, true)).toBeUndefined();
});
