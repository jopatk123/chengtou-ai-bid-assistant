import { expect, test } from "vitest";
import {
  fillProposal,
  vehicleChanges,
  labelledChanges,
} from "../../apps/desktop/src/main/modules/writing/repair-proposals";
import { selectSectionFacts } from "../../apps/desktop/src/main/modules/writing/section-fact-selection";
const body = {
  title: "保障车辆配置",
  lines: [
    "1. 保障车辆1台：【待填写：车辆类型、车牌号、自有或租赁情况】",
    "电话：【待填写】",
    "应急方案【待填写】",
    "|表格【待填写】|",
  ],
  chapterId: "a",
  markdown: true,
  adoptionId: "b",
  bodyId: "c",
  scores: [],
};
const vehicle = {
  groupTitle: "保障车辆",
  id: "a",
  version: 1,
  label: "工程车 · ABC",
  value: "自有工程车 ABC",
};
test("只有已确认事实与空位唯一对应才匹配", () => {
  const phone = { ...vehicle, label: "电话", value: "123" };
  expect(labelledChanges(body, [phone])[0].after).toBe("电话：123");
  expect(labelledChanges(body, [phone, phone])).toHaveLength(0);
  expect(vehicleChanges(body, [vehicle])[0].after).toContain("自有工程车 ABC");
  expect(vehicleChanges(body, [vehicle, vehicle])).toHaveLength(0);
  expect(
    selectSectionFacts(
      [
        ...Array.from({ length: 30 }, () => phone).map((x) => ({
          ...x,
          groupTitle: "联系",
        })),
        vehicle,
      ],
      body.title,
    ),
  ).toContain(vehicle);
});
test("不接受表格、联系方式、追加时限或复核标记", () => {
  for (const line of [0, 1, 3])
    expect(fillProposal(body, line, "待确认")).toBeUndefined();
  for (const fill of ["2小时", "待填写", "【核实】", "\n新段"])
    expect(fillProposal(body, 2, fill)).toBeUndefined();
});
