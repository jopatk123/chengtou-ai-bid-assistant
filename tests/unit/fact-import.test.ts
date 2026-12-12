import { expect, test } from "vitest";
import { previewFactImport } from "@chengtou/contracts";
const table = "| 字段 | 内容 |\n| :--- | ---: |\n";
const parse = (s: string) => previewFactImport(s, "资料.md", []);
test("多张键值表保留值和行号，模拟标记随取值，其他表格不混入", () => {
  const result = parse(
    "# 虚构公司\r\n" +
      table +
      "| 公司 | 甲\\|乙 |\n\n|角色|姓名|\n|---|---|\n|经理|甲|\n" +
      table +
      "| 值班 | 每日 |",
  );
  expect(result.items).toEqual([
    {
      label: "公司",
      value: "【待复核】（模拟）甲|乙",
      line: 4,
      sourceNote: "资料.md · 第 4 行",
    },
    {
      label: "值班",
      value: "【待复核】（模拟）每日",
      line: 11,
      sourceNote: "资料.md · 第 11 行",
    },
  ]);
});
test("同名项均跳过，既有事实不覆盖，保留其他可选项", () => {
  const result = previewFactImport(
    table +
      "| ABC | 一 |\n|ＡｂＣ|二|\n| 项目 经理 | 甲 |\n| 服务时间 | 每日 |",
    "a.md",
    [{ label: "项目经理" }],
  );
  expect(result.items.map((i) => i.value)).toEqual(["每日"]);
  expect(result.skipped.map((i) => i.line)).toEqual([3, 4, 5]);
});
test("跳过敏感字段、残缺行和超长行，不在预览结果回传其值", () => {
  const r = parse(
    table +
      "|联系人 / 电话|张 / 12345678901|\n|备注|邮箱：a@example.com|\n|内容|【待填写】|\n|测试|甲|乙|\n|名称|" +
      "长".repeat(4001) +
      "|",
  );
  expect(r.items).toEqual([]);
  expect(r.skipped).toHaveLength(5);
  expect(JSON.stringify(r)).not.toMatch(/12345678901|example/);
});
test("代码示例及无分隔行不生成事实", () => {
  expect(
    parse("~~~md\n" + table + "|测试|甲|\n~~~\n|字段|内容|\n|测试|乙|").items,
  ).toEqual([]);
});
