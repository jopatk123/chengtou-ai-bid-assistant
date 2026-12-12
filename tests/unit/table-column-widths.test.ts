import { expect, test } from "vitest";
import {
  minColumnRatio,
  tableColumnWidths,
} from "../../apps/desktop/src/main/infra/content/table-column-widths";

const textWidth = 8845;

test("各列内容等长时仍按版心等分", () => {
  const widths = tableColumnWidths(
    [
      ["环节", "巡检", "复核"],
      ["记录", "打卡", "签字"],
    ],
    textWidth,
  );
  expect(widths).toEqual([4422, 4423]);
});

test("窄列按内容收窄，长列占多数但不把窄列压没", () => {
  const widths = tableColumnWidths(
    [
      ["序号", "1", "2"],
      ["内容", "每日巡检一次并汇总巡检记录，异常情况当日上报。"],
    ],
    textWidth,
  );
  expect(widths[0]).toBeLessThan(widths[1]);
  // 短列不低于版心的 8%，长列占多数但仍给短列留出可读宽度。
  expect(widths[0]).toBeGreaterThanOrEqual(
    Math.floor(textWidth * minColumnRatio),
  );
  expect(widths[0]).toBeLessThan(textWidth / 4);
  expect(widths[1]).toBeGreaterThan(textWidth / 2);
  // 取整余数给最后一列，总和始终等于版心宽度。
  expect(widths.reduce((sum, width) => sum + width, 0)).toBe(textWidth);
});

test("列数多到下限之和超过版心时仍按比例收敛且不出现零宽列", () => {
  const columns = Array.from({ length: 12 }, (_, i) => ["列" + (i + 1), "值"]);
  const widths = tableColumnWidths(columns, textWidth);
  expect(widths).toHaveLength(12);
  expect(widths.every((width) => width > 0)).toBe(true);
  expect(widths.reduce((sum, width) => sum + width, 0)).toBe(textWidth);
});

test("空单元格按一个字宽参与分配，不把整列算成零", () => {
  const widths = tableColumnWidths(
    [["", "  "], ["内容较长的一列文案"]],
    textWidth,
  );
  expect(widths[0]).toBeGreaterThan(0);
  expect(widths[1]).toBeGreaterThan(widths[0]);
});

test("没有列时返回空数组", () => {
  expect(tableColumnWidths([], textWidth)).toEqual([]);
});
