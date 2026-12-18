import { expect, test } from "vitest";
import {
  findingRows,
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
  expect(findingRows(data, 2, [candidate])[0]).toMatchObject({
    kind: "内容冲突",
    canAdopt: false,
  });
  expect(findingRows(data, 2, [{ ...candidate, quote: "一年" }])[0].kind).toBe(
    "归档",
  );
  expect(
    findingRows(
      data,
      2,
      [candidate, { ...candidate, quote: "两年" }].map((f) => ({
        ...f,
        label: "交货地点",
      })),
    ).map((r) => [r.kind, r.canAdopt]),
  ).toEqual([
    ["内容冲突", true],
    ["内容冲突", true],
  ]);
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

const finding: TenderFinding = {
  ...source,
  group: "采购需求",
  quote: "每周巡检",
  action: "制定计划",
  location: "第 1 页",
  status: "待核对",
};

test("普通条款和已处理项归档，风险与建议分开显示且保留报告原始下标", () => {
  const rows = findingRows({}, 1, [
    finding,
    { ...finding, group: "否决风险" },
    { ...finding, group: "强制要求" },
    { ...finding, group: "疑点" },
    { ...finding, group: "项目概述" },
    { ...finding, group: "疑点", status: "已核对" },
    { ...finding, group: "项目概述", status: "不适用" },
    { ...finding, group: "项目概述", status: "已采纳", automatic: "已补入" },
  ]);
  expect(rows.map((row) => row.kind)).toEqual([
    "归档",
    "风险与疑点",
    "风险与疑点",
    "风险与疑点",
    "建议补充",
    "归档",
    "归档",
    "归档",
  ]);
  expect(rows[4]).toMatchObject({ index: 4, canAdopt: true });
});

test("同一评分行分值有差异、同名不同来源提示冲突，忽略后归档", () => {
  const score = { ...finding, group: "技术评分" as const, row: 2, points: 5 };
  const data = {
    technicalScores: {
      lockedVersion: 1,
      result: {
        version: 1,
        scopeVersion: 1,
        rules: [],
        sources: {},
        items: [
          {
            id: "1",
            sourceKey: "a:1:1",
            name: score.label,
            points: 5,
            criterion: score.quote,
            row: 2,
          },
        ],
      },
    },
  };
  const rows = findingRows(data, 1, [
    score,
    { ...score, points: 4 },
    { ...score, row: 3 },
    { ...score, row: 3, status: "不适用" },
    { ...score, row: 4, label: "新评分" },
  ]);
  expect(rows.map((row) => row.kind)).toEqual([
    "归档",
    "内容冲突",
    "内容冲突",
    "归档",
    "建议补充",
  ]);
  expect(rows[1].canAdopt).toBe(false);
  expect(rows[2].canAdopt).toBe(false);
});
