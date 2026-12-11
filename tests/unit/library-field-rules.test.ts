import { expect, test } from "vitest";
import {
  assetIdList,
  dateText,
  entryId,
  nonNegativeNumber,
  stringList,
  yearMonthText,
} from "../../apps/desktop/src/main/modules/library/field-rules";

test("条目 ID 只接受非空字符串", () => {
  expect(entryId(" asset-1 ")).toBe("asset-1");
  for (const value of ["", "   ", null, undefined, 1, {}]) {
    expect(entryId(value)).toBeNull();
  }
});

test("日期只接受真实存在的 YYYY-MM-DD，空串按未填写处理", () => {
  expect(dateText(" 2028-06-30 ")).toEqual({ ok: true, date: "2028-06-30" });
  expect(dateText("")).toEqual({ ok: true, date: null });
  expect(dateText(null)).toEqual({ ok: true, date: null });
  for (const value of ["2028-6-30", "2028/06/30", "2028-02-30", "2028-13-01"]) {
    expect(dateText(value)).toEqual({ ok: false, reason: "date_invalid" });
  }
  expect(dateText(20280630)).toEqual({ ok: false, reason: "malformed" });
});

test("年月只接受 YYYY-MM 且月份在 1 到 12 之间", () => {
  expect(yearMonthText("2025-03")).toEqual({ ok: true, date: "2025-03" });
  expect(yearMonthText("")).toEqual({ ok: true, date: null });
  for (const value of ["2025-3", "2025-00", "2025-13", "2025-03-01"]) {
    expect(yearMonthText(value)).toEqual({ ok: false, reason: "date_invalid" });
  }
});

test("数值字段只接受非负有限数", () => {
  expect(nonNegativeNumber(986)).toEqual({ ok: true, value: 986 });
  expect(nonNegativeNumber(0)).toEqual({ ok: true, value: 0 });
  expect(nonNegativeNumber(null)).toEqual({ ok: true, value: null });
  expect(nonNegativeNumber(-1)).toEqual({
    ok: false,
    reason: "number_invalid",
  });
  expect(nonNegativeNumber(Number.NaN)).toEqual({
    ok: false,
    reason: "number_invalid",
  });
  expect(nonNegativeNumber("986")).toEqual({ ok: false, reason: "malformed" });
});

test("字符串列表去空白、去空项、去重并保持顺序", () => {
  expect(stringList([" 一级建造师 ", "", "一级建造师", "安全员"])).toEqual({
    ok: true,
    items: ["一级建造师", "安全员"],
  });
  expect(stringList("一级建造师")).toEqual({ ok: false, reason: "malformed" });
  expect(stringList([1])).toEqual({ ok: false, reason: "malformed" });
  expect(stringList(["证".repeat(101)])).toEqual({
    ok: false,
    reason: "list_invalid",
  });
  expect(stringList(Array.from({ length: 51 }, () => "证"))).toEqual({
    ok: false,
    reason: "list_invalid",
  });
});

test("图片 ID 列表只接受非空字符串，去空白并去重", () => {
  expect(assetIdList([" a-1 ", "a-1", "a-2"])).toEqual({
    ok: true,
    items: ["a-1", "a-2"],
  });
  expect(assetIdList([""])).toEqual({ ok: false, reason: "malformed" });
  expect(assetIdList([1])).toEqual({ ok: false, reason: "malformed" });
  expect(assetIdList(undefined)).toEqual({ ok: false, reason: "malformed" });
});
