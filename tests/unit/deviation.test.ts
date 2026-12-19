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
