import { expect, test } from "vitest";
import {
  findSubjectStatements,
  isConsistentStatement,
  normalizeStatementValue,
} from "../../apps/desktop/src/main/modules/writing/consistency-statements";

test("只识别标签后紧跟冒号的陈述", () => {
  expect(
    findSubjectStatements([
      "本项目采购人：甲公司，联系人：张三。",
      "采购人为甲公司，按服务期限执行。",
      "联系电话：0571-12345678",
    ]),
  ).toEqual([
    { subject: "采购人", value: "甲公司", excerpt: "采购人：甲公司" },
    { subject: "联系人", value: "张三", excerpt: "联系人：张三" },
    {
      subject: "联系电话",
      value: "0571-12345678",
      excerpt: "联系电话：0571-12345678",
    },
  ]);
});

test("同义标签归入同一主体，较长标签优先", () => {
  expect(
    findSubjectStatements([
      "招标人名称：甲公司；甲方：乙公司；项目联系人：王五",
    ]),
  ).toEqual([
    { subject: "采购人", value: "甲公司", excerpt: "招标人名称：甲公司" },
    { subject: "采购人", value: "乙公司", excerpt: "甲方：乙公司" },
    { subject: "联系人", value: "王五", excerpt: "项目联系人：王五" },
  ]);
});

test("值在标点处截断，并去掉尾部残留标签", () => {
  expect(
    findSubjectStatements(["采购人：甲公司 联系人：张三。预算金额：100万元"]),
  ).toEqual([
    { subject: "采购人", value: "甲公司", excerpt: "采购人：甲公司" },
    { subject: "联系人", value: "张三", excerpt: "联系人：张三" },
    { subject: "预算金额", value: "100万元", excerpt: "预算金额：100万元" },
  ]);
});

test("指向别处、空白值和超长散文不算陈述", () => {
  expect(
    findSubjectStatements([
      "采购人：详见招标公告",
      "联系人：",
      "服务期限：" + "长期".repeat(60),
      "采购人  甲公司",
    ]),
  ).toEqual([]);
});

test("比较前忽略空白、引号和括号", () => {
  expect(normalizeStatementValue(" 甲 公司（重新招标） ")).toBe(
    "甲公司重新招标",
  );
  expect(isConsistentStatement("甲公司", "「甲公司」")).toBe(true);
  expect(isConsistentStatement("甲公司", "甲公司（重新招标）")).toBe(true);
  expect(isConsistentStatement("甲公司", "乙公司")).toBe(false);
});

test("数字不同即冲突，数字相同且互相包含即一致", () => {
  expect(isConsistentStatement("0571-12345678", "0571-87654321")).toBe(false);
  expect(isConsistentStatement("100万元", "100.00万元")).toBe(false);
  expect(isConsistentStatement("100万元", "100万元整")).toBe(true);
  expect(isConsistentStatement("合同签订后30日内", "30个日历日")).toBe(false);
});

test("正文摘录只写到标点时与台账对应段一致", () => {
  expect(
    isConsistentStatement("合同签订后30日内，质保期2年", "合同签订后30日内"),
  ).toBe(true);
  expect(
    isConsistentStatement("合同签订后30日内，质保期2年", "合同签订后45日内"),
  ).toBe(false);
});
