import {
  chineseAmountMatchesFen,
  decimalToFen,
  formatFen,
  multiplyToFen,
  normalizeChineseAmount,
  parseDecimalString,
  toChineseAmount,
} from "@chengtou/contracts";
import { expect, test } from "vitest";

test("十进制字符串只接受非负数并保留小数位数", () => {
  expect(parseDecimalString("12.30")).toEqual({ units: 1230n, scale: 2 });
  expect(parseDecimalString(" 1,234.50 ")).toEqual({
    units: 123450n,
    scale: 2,
  });
  for (const invalid of ["1,2", "1,,234", "1234,567", "1.2,3", ",123", "123,"])
    expect(parseDecimalString(invalid)).toBeNull();
  expect(decimalToFen("1,234,567.89")).toBe(123456789);
  expect(parseDecimalString("0007")).toEqual({ units: 7n, scale: 0 });
  expect(parseDecimalString("0")).toEqual({ units: 0n, scale: 0 });
  expect(parseDecimalString("")).toBeNull();
  expect(parseDecimalString(null)).toBeNull();
  expect(parseDecimalString("-1")).toBeNull();
  expect(parseDecimalString("1e3")).toBeNull();
  expect(parseDecimalString("1.2345678")).toBeNull();
});

test("金额转分按四舍五入且没有浮点误差", () => {
  expect(decimalToFen("1.005")).toBe(101);
  expect(decimalToFen("0.005")).toBe(1);
  expect(decimalToFen("0.004")).toBe(0);
  expect(decimalToFen("1234.56")).toBe(123456);
  expect(decimalToFen("1,000")).toBe(100000);
  expect(decimalToFen("abc")).toBeNull();
});

test("数量乘单价按十进制算到分", () => {
  expect(multiplyToFen("0.1", "0.2")).toBe(2);
  expect(multiplyToFen("3", "1.25")).toBe(375);
  expect(multiplyToFen("2", "1.005")).toBe(201);
  expect(multiplyToFen("12.5", "8")).toBe(10000);
  expect(multiplyToFen("2", null)).toBeNull();
  expect(multiplyToFen("2", "-1")).toBeNull();
});

test("中文大写覆盖零、组内零、跨组零与角分", () => {
  const cases: [number, string][] = [
    [0, "零元整"],
    [1, "零元零壹分"],
    [10, "零元壹角"],
    [100, "壹元整"],
    [105, "壹元零伍分"],
    [150, "壹元伍角"],
    [1001, "壹拾元零壹分"],
    [10001, "壹佰元零壹分"],
    [100001, "壹仟元零壹分"],
    [1000000, "壹万元整"],
    [1000100, "壹万零壹元整"],
    [1050000, "壹万零伍佰元整"],
    [10000000000, "壹亿元整"],
    [10001000000, "壹亿零壹万元整"],
    [100000001, "壹佰万元零壹分"],
    [123456789, "壹佰贰拾叁万肆仟伍佰陆拾柒元捌角玖分"],
  ];
  for (const [fen, expected] of cases)
    expect(toChineseAmount(fen), `fen=${fen}`).toBe(expected);
});

test("大写归一后可做大小写一致性校验", () => {
  expect(normalizeChineseAmount("人民币壹圆正")).toBe("壹元整");
  expect(normalizeChineseAmount("貳佰參拾陸圓")).toBe("贰佰叁拾陆元");
  expect(chineseAmountMatchesFen(100, "壹圆正")).toBe(true);
  expect(chineseAmountMatchesFen(100, "人民币壹元整")).toBe(true);
  expect(chineseAmountMatchesFen(100, "贰元整")).toBe(false);
  expect(chineseAmountMatchesFen(100, "人民币")).toBe(false);
  expect(chineseAmountMatchesFen(100, " 人民币 壹元整")).toBe(true);
  expect(chineseAmountMatchesFen(100, "")).toBe(true);
  expect(() => toChineseAmount(-1)).toThrow();
});

test("分值格式化为固定两位小写金额", () => {
  expect(formatFen(123456)).toBe("1234.56");
  expect(formatFen(5)).toBe("0.05");
  expect(formatFen(null)).toBe("");
});
