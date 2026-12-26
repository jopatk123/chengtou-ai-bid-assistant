import { test, expect } from "vitest";
import { parsePrices } from "../../../apps/desktop/src/renderer/features/workbench/steps/template/pricing-import";
const table = {
  label: "测试",
  tender: false,
  rows: [
    ["采购清单"],
    ["序号", "名称", "数量", "单价（元）"],
    ["1", "巡检", "2", "150.25"],
    ["合计", "", "", "300.50"],
  ],
};
test("投标清单可带单价，招标清单只取数量", () => {
  expect(parsePrices(table)).toMatchObject({
    items: [
      { name: "巡检", quantity: "2", unitPrice: "150.25", source: "user" },
    ],
    errors: [],
  });
  expect(parsePrices({ ...table, tender: true })).toMatchObject({
    items: [{ unitPrice: "", source: "tender" }],
    errors: [],
  });
});
test("不可读的数量或单价保留行号提醒，找不到表头不猜列", () => {
  expect(
    parsePrices({
      ...table,
      rows: [...table.rows, ["2", "检测", "2", "【公式无缓存值】"]],
    }).errors[0],
  ).toContain("第 5 行");
  expect(
    parsePrices({ ...table, rows: [["检测", "5", "9"]] }).errors,
  ).toHaveLength(1);
});
test("已标价工程量清单可按项目编码、项目特征和合价导入", () => {
  const result = parsePrices({
    label: "已标价清单",
    tender: false,
    rows: [
      [
        "序号",
        "项目编码",
        "项目名称",
        "项目特征",
        "计量单位",
        "工程量",
        "综合单价",
        "合价",
      ],
      [
        "1",
        "010101001001",
        "挖一般土方",
        "三类土，弃土运距 5km，项目特征远长于一百二十字".repeat(2),
        "m3",
        "100",
        "50",
        "5000",
      ],
      ["2", "", "安全文明施工费", "", "项", "", "", "2000"],
    ],
  });
  expect(result.errors).toEqual([]);
  expect(result.items).toMatchObject([
    {
      name: "挖一般土方",
      spec: expect.stringContaining("010101001001"),
      unit: "m3",
      quantity: "100",
      unitPrice: "50",
    },
    {
      name: "安全文明施工费",
      quantity: "1",
      unitPrice: "2000",
    },
  ]);
});
test("服务报价表没有数量或合价时不识别表头", () => {
  expect(
    parsePrices({
      label: "服务",
      tender: false,
      rows: [
        ["序号", "技术服务项目", "单价（元）"],
        ["1", "雷达监测站数据服务", "100"],
      ],
    }).errors[0],
  ).toContain("未识别表头");
});
