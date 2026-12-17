import { expect, test } from "vitest";
import { readableExtractedText } from "../../../apps/desktop/src/renderer/features/workbench/steps/analysis/readable-criterion";

test("窄列硬换行的中文拼回一段", () => {
  expect(
    readableExtractedText(
      ["在合", "同签", "订之", "日起", "3个", "月内", "完成"].join("\n"),
    ),
  ).toBe("在合同签订之日起3个月内完成");
});

test("仅用回车分隔的单字行也拼回一段", () => {
  expect(readableExtractedText(["福", "州", "海", "关"].join("\r"))).toBe(
    "福州海关",
  );
});

test("西文硬换行补空格", () => {
  expect(readableExtractedText("Service\nPeriod")).toBe("Service Period");
});

test("空行仍分段", () => {
  expect(readableExtractedText("第一段内容。\n\n第二段内容。")).toBe(
    "第一段内容。\n\n第二段内容。",
  );
});

test("在句号后的圈号分项处换行，便于长标准阅读", () => {
  expect(
    readableExtractedText(
      "完全满足招标文件要求的得52分。①带“★”的参数为关键性参数。",
    ),
  ).toBe("完全满足招标文件要求的得52分。\n①带“★”的参数为关键性参数。");
});

test("没有圈号分项时保持原文", () => {
  expect(readableExtractedText("方案完整、措施具体得 12–15 分")).toBe(
    "方案完整、措施具体得 12–15 分",
  );
});
