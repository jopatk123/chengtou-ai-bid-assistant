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
