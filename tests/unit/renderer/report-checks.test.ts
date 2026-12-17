import { expect, test } from "vitest";
import {
  reportChecks,
  isMissing,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/analysis/report-checks";
import type { TenderFinding, DeliveryState } from "@chengtou/contracts";

const source = {
  fileId: "a",
  generation: 1,
  ordinal: 1,
  label: "采购文件",
  block: { kind: "paragraph" as const, text: "服务期：一年", ordinal: 1 },
};
test("同一范围对照期限别名，忽略重复值、已处理候选和旧范围提示", () => {
  const delivery: DeliveryState = {
    lockedVersion: 2,
    result: {
      version: 1,
      scopeVersion: 2,
      fields: [{ label: "服务期", value: "一年", source }],
    },
  };
  const candidate: TenderFinding = {
    ...source,
    group: "交付服务",
    label: "服务期限",
    quote: "365 天",
    action: "核对起止时间",
    location: "第 1 页",
    status: "待核对",
  };
  const data = { delivery };
  expect(reportChecks(data, 2, [candidate])[0].message).toContain(
    "服务期限有 2 种表述",
  );
  expect(reportChecks(data, 2, [{ ...candidate, status: "已核对" }])).toEqual(
    [],
  );
  expect(reportChecks(data, 2, [{ ...candidate, quote: "一年" }])).toEqual([]);
  expect(reportChecks(data, 3, [candidate])).toEqual([]);
  expect(isMissing("未提取到明确标注的项目概述，请核对原文。")).toBe(true);
  expect(isMissing("评分表缺少分值或评分标准列")).toBe(false);
});
