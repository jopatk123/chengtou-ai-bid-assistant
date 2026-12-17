import { test, expect } from "vitest";
import { repeatedParagraphs } from "../../apps/desktop/src/main/modules/writing/repeated-paragraphs";
test("仅提示跨节的相同长段，空格与同节重复不增加次数", () => {
  const para = "项目实施流程".repeat(20);
  const sections = new Map([
    ["a", [para, para, "短语"]],
    ["b", ["短语", para + " "]],
    ["c", ["另".repeat(80)]],
  ]);
  expect(repeatedParagraphs(sections)).toEqual([
    { excerpt: para.slice(0, 80), chapterIds: ["a", "b"] },
  ]);
});
