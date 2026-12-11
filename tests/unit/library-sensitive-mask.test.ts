import { expect, test } from "vitest";
import { maskSensitive } from "../../apps/desktop/src/main/modules/library/sensitive-mask";

test("未填写与空串都不产生脱敏值", () => {
  expect(maskSensitive(null)).toBeNull();
  expect(maskSensitive("")).toBeNull();
});

test("够长时保留首尾各 4 位，中间按原长度遮蔽", () => {
  // 20 位：首 4 + 12 个 * + 尾 4
  expect(maskSensitive("91350100MA2XXXXX0129")).toEqual({
    masked: "9135************0129",
  });
  // 12 位是刚好够长的边界：中间遮蔽 4 位
  expect(maskSensitive("123456789012")).toEqual({ masked: "1234****9012" });
});

test("不足 12 个字符时全部遮蔽，避免首尾拼回原值", () => {
  expect(maskSensitive("13800002046")).toEqual({ masked: "***********" });
  expect(maskSensitive("0591")).toEqual({ masked: "****" });
});

test("脱敏值长度与原值一致，且不含原值完整内容", () => {
  const value = "中国建设银行福州五四支行6222000011112222";
  const masked = maskSensitive(value);
  expect(masked?.masked).toHaveLength(value.length);
  expect(masked?.masked).not.toContain("6222000011112222");
  expect(masked?.masked.startsWith(value.slice(0, 4))).toBe(true);
  expect(masked?.masked.endsWith(value.slice(-4))).toBe(true);
});
