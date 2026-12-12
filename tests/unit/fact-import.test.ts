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
test("多人同岗、业绩及证书按表头取值，不把评分、联系方式、文件名和金额拼进事实", () => {
  const r = parse(
    [
      "|姓名|角色|电话|专业|证书与得分点|",
      "|---|---|---|---|---|",
      "|甲|技术员|13800000000|计算机|工程师（满分 3 分）|",
      "|乙|技术员|13900000000|通信|助理工程师|",
      "",
      "|项目名称|合同金额|采购人|履行时间|",
      "|---|---|---|---|",
      "|服务项目|100 万元|甲方|2024|",
      "",
      "|名称|类型|对应评审项|占位图|",
      "|---|---|---|---|",
      "|测试证书|资质|C1|demo.png|",
    ].join("\n"),
  );
  expect(r.items.map((i) => i.label)).toEqual([
    "技术员 · 甲",
    "技术员 · 乙",
    "业绩 · 服务项目",
    "资质 · 测试证书",
  ]);
  expect(r.items[0].value).toContain("证书：工程师");
  expect(r.items[3].value).toContain("【待复核：核对原件】");
  expect(JSON.stringify(r)).not.toMatch(/满分|万元|000000|demo.png|C1/);
});
test("多列表遇错列或缺主键不串行，重复表头不猜列", () => {
  const r = parse(
    "|项目名称|采购人|履行时间|\n|---|---|---|\n||甲|2024|\n|项目|甲|\n\n|名称|名称|类型|有效期|\n|---|---|---|---|\n|甲|乙|证书|2025|",
  );
  expect(r.items).toEqual([]);
  expect(r.skipped).toHaveLength(2);
});
