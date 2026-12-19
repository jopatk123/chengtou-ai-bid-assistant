import { test, expect } from "vitest";
import {
  clauseDraft,
  extractClauses,
} from "../../apps/desktop/src/main/modules/business/business-clauses";
import { singleLot } from "../../apps/desktop/src/main/modules/business/tender-forms";
import { matchItemPrices } from "../../apps/desktop/src/main/modules/business/item-prices";
import { checkBusinessFillReply } from "../../apps/desktop/src/main/modules/business/business-fill-material";
const paragraph = (text: string, ordinal: number) => ({
  text,
  ordinal,
  kind: "paragraph" as const,
});
test("采购包、唯一标的和格式同时明确才推定品目号", () => {
  const blocks = [
    paragraph("采购包1：", 0),
    {
      ...paragraph("标的", 1),
      rows: [
        ["序号", "标的名称"],
        ["1", "服务"],
      ],
    },
  ];
  expect(singleLot(blocks)?.item).toBe("");
  const form = {
    ...paragraph("样表", 2),
    rows: [
      ["采购包", "品目号"],
      ["*", "*-1"],
    ],
  };
  expect(singleLot([...blocks, form])?.item).toBe("1-1【待复核】");
  expect(
    singleLot([...blocks, form, paragraph("采购包2：", 3)]),
  ).toBeUndefined();
});
test("商务条款跨包、截断、缺块时不拼接", () => {
  const blocks = [
    "三、商务要求（实质性要求）",
    "包：1",
    "（一）服务时间",
    "1.验收后3年",
    "四、其他事项",
  ].map(paragraph);
  expect(extractClauses(blocks, "1")).toHaveLength(1);
  expect(extractClauses(blocks.slice(0, -1), "1")).toBeUndefined();
  expect(extractClauses(blocks, "2")).toBeUndefined();
  blocks[3].ordinal++;
  expect(extractClauses(blocks, "1")).toBeUndefined();
});
test("商务答复保护期限、比例和不等号，长文额度仅对逐项起草放开", () => {
  const row = {
    id: "biz-answer-a",
    instruction: "2.服务期3年，响应时间<3秒，违约金10%。",
  };
  expect(
    clauseDraft(row, "我方提供3年服务，响应时间<3秒，违约金10%。").source,
  ).toBe("ai");
  for (const v of [
    "我方提供3年服务，响应时间3秒，违约金10%。",
    "服务期1年",
    "完全满足",
    "已完成",
  ])
    expect(clauseDraft(row, v).source).toBe("rule");
  for (const id of [row.id, "regular"]) {
    expect(
      checkBusinessFillReply(
        JSON.stringify({ values: [{ id, value: "甲".repeat(250) }] }),
        new Set([id]),
      ).status,
    ).toBe(id === row.id ? "ready" : "invalid");
  }
});
test("分项必须一一匹配并与已确认总额一致，数量非一不套用总额", () => {
  const items = [
    { name: "甲", quantity: "1", amount: 100 },
    { name: "乙", quantity: "1", amount: 200 },
  ];
  expect(matchItemPrices(["乙", "甲"], items, 300)).toEqual([
    "2.00",
    "1.00",
    "3.00",
  ]);
  expect(matchItemPrices(["乙", "甲"], items, 301)).toBeUndefined();
  expect(matchItemPrices(["甲", "甲"], items, 300)).toBeUndefined();
  items[0].quantity = "2";
  expect(matchItemPrices(["甲", "乙"], items, 300)).toBeUndefined();
});
test("专项承诺必须由我方承担服务期运维，不接受反向责任", () => {
  const row = {
    id: "biz-letter-test",
    instruction: "【★评审项1】服务期内设备、平台、网络运维由供应商承担。",
  };
  const valid = "我方承诺服务期内设备、平台、网络运维均由我方承担。";
  expect(clauseDraft(row, valid).source).toBe("ai");
  expect(
    clauseDraft(row, valid.replace("由我方承担", "由采购人承担")).source,
  ).toBe("rule");
});
