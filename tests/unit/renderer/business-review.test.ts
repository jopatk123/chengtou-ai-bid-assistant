import { test, expect } from "vitest";
import type { BusinessFieldValue } from "@chengtou/contracts";
import {
  queueFor,
  relatedFields,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/template/business-review";
const base: BusinessFieldValue = {
  fieldId: "a",
  name: "单位",
  chapterId: "1",
  status: "pending",
  signature: false,
  required: true,
  kind: "text",
  fillBy: "manual",
};
test("审核按处理方式分组，待复核优先于候选，已采纳和不适用退出待办", () => {
  expect(
    [
      base,
      { ...base, signature: true },
      { ...base, kind: "attachment" },
      { ...base, status: "filled" as const, source: "ai" as const },
      { ...base, needsReview: true },
      { ...base, status: "filled" as const, source: "user" as const },
      { ...base, status: "na" as const },
    ].map(queueFor),
  ).toEqual([
    "缺少信息",
    "签章",
    "附件",
    "AI 候选",
    "待复核",
    undefined,
    undefined,
  ]);
});
test("同步只提供同名同类型位置，跳过已有共用关系、签章及不适用项", () => {
  const other = { ...base, fieldId: "b" };
  expect(
    relatedFields(
      [
        base,
        other,
        { ...other, fieldId: "c", sharedGroupKey: "group" },
        { ...other, fieldId: "d", signature: true },
        { ...other, fieldId: "e", status: "na" },
      ],
      "a",
    ),
  ).toEqual([other]);
});
