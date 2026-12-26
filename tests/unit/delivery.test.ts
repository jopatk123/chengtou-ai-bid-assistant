import { expect, test } from "vitest";
import { extractDelivery } from "../../apps/desktop/src/main/delivery";
import type { SourceBlock, WorkingCopy } from "@chengtou/contracts";

function scope(blocks: SourceBlock[]): WorkingCopy {
  return {
    revision: "r",
    name: "一标",
    scopeId: "1",
    addendumDecisions: [],
    files: [{ id: "f", name: "招标.docx", generation: 1, blocks }],
  };
}
test("保留同名要求的多个值和起算条件，忽略非交付时间", () => {
  const result = extractDelivery(
    scope([
      {
        ordinal: 2,
        kind: "paragraph",
        text: "投标有效期：90 日\n交货期：收到订单后 3 个工作日内\n交货期：紧急订单当日送达",
      },
    ]),
  );
  expect(result.map((f) => f.value)).toEqual([
    "收到订单后 3 个工作日内",
    "紧急订单当日送达",
  ]);
  expect(() =>
    extractDelivery(
      scope([{ ordinal: 0, kind: "paragraph", text: "投标有效期：90 日" }]),
    ),
  ).toThrow("未提取");
});
test("混合字段表头和键值表均保留交付要求的原始行号", () => {
  const result = extractDelivery(
    scope([
      {
        ordinal: 0,
        kind: "table",
        text: "",
        rows: [
          ["项目编号", "服务期限", "备注"],
          ["B", "一年", "续签另议"],
        ],
      },
      {
        ordinal: 1,
        kind: "table",
        text: "",
        rows: [
          ["交付要求：", "提交清单\n附原件"],
          ["服务期", "二年"],
        ],
      },
    ]),
  );
  expect(result.map((f) => [f.label, f.value, f.source.row])).toEqual([
    ["服务期限", "一年", 2],
    ["交付要求", "提交清单\n附原件", 1],
    ["服务期", "二年", 2],
  ]);
});

test("施工招标「工期要求：总工期为 N 个日历天」抽成工期", () => {
  const result = extractDelivery(
    scope([
      {
        ordinal: 0,
        kind: "paragraph",
        text: "工期要求：总工期为 768 个日历天。投标有效期：90 日。",
      },
    ]),
  );
  expect(result.map((f) => [f.label, f.value])).toEqual([
    ["工期", "768日历天"],
  ]);
});

test("工期不把逗号后的缺陷责任期吃进确认值", () => {
  const result = extractDelivery(
    scope([
      {
        ordinal: 0,
        kind: "paragraph",
        text: "计划工期：768日历天，缺陷责任期24个月。",
      },
    ]),
  );
  expect(result.map((f) => [f.label, f.value])).toEqual([
    ["计划工期", "768日历天"],
  ]);
});

test("带编号的标签与「服务时间」口径也能识别", () => {
  const result = extractDelivery(
    scope([
      {
        ordinal: 0,
        kind: "paragraph",
        text: "1.服务时间：合同签订之日起3个月内完成建设，验收后运维服务期3年。\n（2）服务期限：自验收合格之日起3年",
      },
    ]),
  );
  expect(result.map((f) => [f.label, f.value.slice(0, 12)])).toEqual([
    ["服务时间", "合同签订之日起3个月内完"],
    ["服务期限", "自验收合格之日起3年"],
  ]);
});
