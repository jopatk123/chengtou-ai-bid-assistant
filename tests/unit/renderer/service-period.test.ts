import { expect, test } from "vitest";
import type {
  ServicePeriodFact,
  ServicePeriodReview,
} from "@chengtou/contracts";
import {
  servicePeriodNeedsParse,
  uniqueServicePeriod,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/facts/service-period";

const source = {
  fileId: "file",
  generation: 1,
  ordinal: 6,
  row: 2,
  label: "块 6 · 行 2",
};

function fact(
  value: string,
  extra?: Partial<ServicePeriodFact>,
): ServicePeriodFact {
  return {
    key: "service_period",
    scopeVersion: 1,
    analysisResultVersion: 2,
    value,
    source,
    ...extra,
  };
}

test("范围或解析未就绪时不能核对，目录确认不再作为前置", () => {
  expect(servicePeriodNeedsParse("scope_required")).toBe(true);
  expect(servicePeriodNeedsParse("outline_required")).toBe(true);
  expect(servicePeriodNeedsParse("ready")).toBe(false);
  expect(servicePeriodNeedsParse("ambiguous")).toBe(false);
  expect(servicePeriodNeedsParse("not_found")).toBe(false);
});

test("唯一期限和多处相同文字可继承，冲突不生成默认确认", () => {
  const ready: ServicePeriodReview = {
    status: "ready",
    reviewKey: "a".repeat(64),
    fact: fact("十二个月"),
  };
  expect(uniqueServicePeriod(ready)).toEqual({
    key: ready.reviewKey,
    value: "十二个月",
  });
  const same: ServicePeriodReview = {
    status: "ambiguous",
    candidates: [
      { ...fact("十二个月"), reviewKey: "b".repeat(64) },
      { ...fact(" 十二个月 "), reviewKey: "c".repeat(64) },
    ],
  };
  expect(uniqueServicePeriod(same)).toEqual({
    key: "b".repeat(64),
    value: "十二个月",
  });
  const conflict: ServicePeriodReview = {
    status: "ambiguous",
    candidates: [
      { ...fact("十二个月"), reviewKey: "d".repeat(64) },
      { ...fact("六个月"), reviewKey: "e".repeat(64) },
    ],
  };
  expect(uniqueServicePeriod(conflict)).toBeNull();
  expect(uniqueServicePeriod({ status: "scope_required" })).toBeNull();
  expect(uniqueServicePeriod({ status: "not_found" })).toBeNull();
});
