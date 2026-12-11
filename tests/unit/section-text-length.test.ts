import { expect, test } from "vitest";
import { countSectionText } from "../../packages/contracts/src/section-text-length";

test.each([
  { paragraphs: [], count: 0 },
  { paragraphs: ["！、…\n\t　 😀"], count: 0 },
  { paragraphs: ["自开工通知之日起十二个月。"], count: 12 },
  { paragraphs: ["巡检 ISO9001 标准、3 次。"], count: 7 },
  { paragraphs: ["𠮷〇 A\u0301B", "ＣＤ２"], count: 4 },
  { paragraphs: ["v2.4", "abc", "def"], count: 4 },
])("按正文而非符号或换行计数（%#）", ({ paragraphs, count }) => {
  expect(countSectionText(paragraphs)).toBe(count);
});
