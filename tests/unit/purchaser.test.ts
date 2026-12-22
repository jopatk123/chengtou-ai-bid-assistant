import { expect, test } from "vitest";
import { extractPurchaser } from "../../apps/desktop/src/main/modules/analysis/purchaser";
import type { SourceBlock, WorkingCopy } from "@chengtou/contracts";

function scope(blocks: SourceBlock[]): WorkingCopy {
  return {
    revision: "r",
    name: "测试",
    scopeId: "1",
    addendumDecisions: [],
    files: [{ id: "f", name: "招标文件", generation: 1, blocks }],
  };
}
const paragraph = (ordinal: number, text: string): SourceBlock => ({
  ordinal,
  kind: "paragraph",
  text,
});
test("同段或相邻段中的联系人随角色切换，跨块号断点清空归属", () => {
  const fields = extractPurchaser(
    scope([
      paragraph(0, "一、采购人信息"),
      paragraph(1, "名称：测试采购单位\n地址：测试路 1 号"),
      paragraph(2, "联系人：甲；电话：111"),
      paragraph(3, "采购代理机构：代理单位；联系人：乙；电话：222"),
      paragraph(4, "招标人联系电话：333"),
      paragraph(6, "联系人：未注明角色"),
    ]),
  );
  expect(fields.map((f) => [f.label, f.value])).toEqual([
    ["采购人", "测试采购单位"],
    ["联系人", "甲"],
    ["联系电话", "111"],
    ["联系电话", "333"],
  ]);
});
test("并列表格只采纳明示采购人列，无归属电话留待核对", () => {
  const fields = extractPurchaser(
    scope([
      {
        kind: "table",
        ordinal: 0,
        text: "",
        rows: [
          ["采购人名称", "代理机构名称", "联系电话", "采购人联系人"],
          ["测试采购单位", "代理单位", "222", "甲"],
        ],
      },
    ]),
  );
  expect(fields.map((f) => [f.label, f.value, f.source.row])).toEqual([
    ["采购人", "测试采购单位", 2],
    ["联系人", "甲", 2],
  ]);
});
test("代理机构资料和无主联系方式不能形成甲方结果", () => {
  expect(() =>
    extractPurchaser(
      scope([
        paragraph(0, "代理机构信息\n名称：代理单位\n联系人：乙"),
        paragraph(1, "联系电话：222"),
      ]),
    ),
  ).toThrow("明确归属");
});

test("同一行用空格和逗号分隔双方信息时，各字段随角色切换", () => {
  const fields = extractPurchaser(
    scope([
      paragraph(0, "采购人：甲单位，联系人：甲 采购代理机构：乙单位 电话：222"),
    ]),
  );
  expect(fields.map(({ value }) => value)).toEqual(["甲单位", "甲"]);
});

test("甲乙方并列表保留单位名称，跳过签约栏其他字段", () => {
  const fields = extractPurchaser(
    scope([
      {
        kind: "table",
        ordinal: 0,
        text: "",
        rows: [
          ["甲方：", "乙方："],
          ["测试采购单位", "测试供应商"],
          ["住所：", "住所："],
          ["开户银行：测试银行", "开户银行："],
          ["签订地点：  \n签约日期： 年 月 日"],
        ],
      },
    ]),
  );
  expect(fields.map(({ value }) => value)).toEqual(["测试采购单位"]);
});
