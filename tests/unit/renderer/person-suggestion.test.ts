import { expect, test } from "vitest";
import { personSuggestion } from "../../../apps/desktop/src/renderer/features/workbench/steps/facts/personSuggestion";
test("按岗预填明确条件，保留人工核对依据", () => {
  const sourceNote =
    "证书：甲、乙；职称：高级工程师；最低年限：5年；依据：第六条";
  expect(personSuggestion({ label: "负责人", sourceNote })).toEqual({
    role: "负责人",
    certificates: "甲，乙",
    titleKeyword: "高级工程师",
    minYears: "5",
    note: sourceNote,
  });
  expect(
    personSuggestion({
      label: "主管",
      sourceNote: "证书：甲或乙；最低年限：若干",
    }),
  ).toMatchObject({ certificates: "", minYears: "" });
});
