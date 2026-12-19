import { expect, test } from "vitest";
import { deviationDraft } from "../../apps/desktop/src/main/modules/business/deviation";
test("偏离建议保留复核标记，缺指标、方向错误或仅安排检测时不能断言无偏离", () => {
  const req = "【评审项3】天线尺寸≥8英尺";
  for (const [a, expected] of [
    ["选配不小于8英尺天线", "拟无偏离"],
    ["选配9英尺天线", "拟正偏离"],
    ["选配7英尺天线", "疑似负偏离"],
    ["核验天线", "逐项核对"],
    ["不超过8英尺", "逐项核对"],
    ["无法满足", "疑似负偏离"],
  ]) {
    const draft = deviationDraft(req, a);
    expect(draft).toContain(expected);
    expect(draft).toContain("待复核");
  }
});

import {
  reviewPrices,
  deviationConflict,
} from "../../apps/desktop/src/main/modules/business/final-review";
test("终审比对大小写、分项与人工偏离结论", () => {
  const field = (name: string, value: string) => ({
    kind: "text",
    status: "filled",
    name,
    value_json: JSON.stringify(value),
    context: name,
  });
  const lines = [{ context: "明细", name: "服务", value: "1200.00" }];
  expect(
    reviewPrices(
      [field("投标总价（小写）", "1,200.0"), field("明细", "1200")],
      120000,
      "壹仟贰佰元整",
      lines,
    ),
  ).toEqual([]);
  expect(
    reviewPrices(
      [field("投标总价（大写）", "壹仟元整"), field("明细", "12")],
      120000,
      "壹仟贰佰元整",
      lines,
    ),
  ).toHaveLength(2);
  expect(deviationConflict("容量≥8套", "提供7套", "无偏离")).toBe(true);
  expect(deviationConflict("容量≥8套", "提供7套", "负偏离")).toBe(false);
});

test("采购人有权拒绝验收与投标人拒绝履约应分别处理", () => {
  const req = "采购人有权拒绝接受不合格服务";
  expect(
    deviationDraft(req, "我方接受采购人有权拒绝接受不合格服务", true),
  ).toContain("拟无偏离");
  expect(deviationDraft(req, "我方拒绝履约", true)).toContain("疑似负偏离");
});
