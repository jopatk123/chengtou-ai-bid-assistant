import { expect, test } from "vitest";
import { personGaps } from "../../apps/desktop/src/main/modules/facts/person-match";

const employee = {
  title: "电气工程高级工程师",
  yearsExperience: 12,
  certificates: ["注册电气工程师", "一级建造师"],
};

test("全部满足时没有差距", () => {
  expect(
    personGaps(
      {
        certificates: ["注册电气工程师"],
        titleKeyword: "高级工程师",
        minYears: 5,
      },
      employee,
    ),
  ).toEqual([]);
});

test("未提出要求时任何员工都满足", () => {
  expect(
    personGaps(
      { certificates: [], titleKeyword: null, minYears: null },
      { title: null, yearsExperience: null, certificates: [] },
    ),
  ).toEqual([]);
});

test("缺少的证书逐条列出，比对前去除首尾空白", () => {
  expect(
    personGaps(
      {
        certificates: [" 注册电气工程师 ", "注册公用设备工程师"],
        titleKeyword: null,
        minYears: null,
      },
      employee,
    ),
  ).toEqual(["缺少证书：注册公用设备工程师"]);
});

test("职称须包含关键字", () => {
  expect(
    personGaps(
      { certificates: [], titleKeyword: "教授级", minYears: null },
      employee,
    ),
  ).toEqual(["职称未包含「教授级」"]);
  expect(
    personGaps(
      { certificates: [], titleKeyword: "高级工程师", minYears: null },
      { ...employee, title: null },
    ),
  ).toEqual(["职称未包含「高级工程师」"]);
});

test("工作年限不足与未填写分别说明", () => {
  expect(
    personGaps(
      { certificates: [], titleKeyword: null, minYears: 15 },
      employee,
    ),
  ).toEqual(["工作年限 12 年，少于要求的 15 年"]);
  expect(
    personGaps(
      { certificates: [], titleKeyword: null, minYears: 5 },
      { ...employee, yearsExperience: null },
    ),
  ).toEqual(["未填写工作年限，要求不少于 5 年"]);
});

test("多项差距按证书、职称、年限的顺序给出", () => {
  expect(
    personGaps(
      {
        certificates: ["注册电气工程师", "造价工程师"],
        titleKeyword: "正高级",
        minYears: 20,
      },
      employee,
    ),
  ).toEqual([
    "缺少证书：造价工程师",
    "职称未包含「正高级」",
    "工作年限 12 年，少于要求的 20 年",
  ]);
});
