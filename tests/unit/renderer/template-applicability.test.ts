import { expect, test } from "vitest";
import { applicabilityEvidence } from "../../../apps/desktop/src/renderer/features/workbench/steps/template/applicability";

function tender(...lines: string[]) {
  return {
    name: "招标文件",
    role: "tender" as const,
    blocks: lines.map((text, ordinal) => ({
      text,
      ordinal,
      kind: "paragraph" as const,
    })),
  };
}
test("按项目原文判断选用条件，排除通用条款和混合采购包", () => {
  const evidence = applicabilityEvidence([
    tender(
      "6.3是否接受联合体投标：",
      "采购包1：不接受",
      "10.7 | 采购包1：不允许合同分包；",
    ),
  ]);
  expect(evidence.consortium?.quote).toContain("采购包1：不接受");
  expect(evidence.subcontract?.quote).toBe("采购包1：不允许合同分包；");
  expect(
    applicabilityEvidence([
      tender(
        "如本项目不接受联合体投标，则…",
        "有下列情形之一的，中标人不得分包：",
      ),
    ]),
  ).toEqual({});
  expect(
    applicabilityEvidence([
      tender(
        "是否接受联合体投标：",
        "采购包1：不接受",
        "采购包2：接受",
        "采购包1：不允许合同分包；",
        "采购包2：允许合同分包；",
      ),
    ]),
  ).toEqual({});
});
