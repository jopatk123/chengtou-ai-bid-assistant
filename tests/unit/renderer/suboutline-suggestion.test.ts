import { expect, test } from "vitest";
import { suggestSuboutline } from "../../../apps/desktop/src/renderer/features/workbench/steps/outline/suboutline-suggestion";

test("优先采用已有评分名称，字数不足整节时仍为剩余内容留出小节", () => {
  expect(suggestSuboutline(1_701, 850, ["巡检", "巡检", "复核"])).toEqual({
    leaves: 3,
    nodes: [
      { title: "巡检", children: [] },
      { title: "复核", children: [] },
      { title: "技术响应 1", children: [] },
    ],
  });
});

test("较长章节可由三级小节承载，并拒绝无法确认的规模", () => {
  const result = suggestSuboutline(6_001, 1_000, []);
  expect(result?.leaves).toBe(7);
  expect(result?.nodes.map(({ children }) => children.length)).toEqual([6, 1]);
  expect(suggestSuboutline(60_000, 1_000, [])).toBeNull();
  expect(suggestSuboutline(3_000, 0, [])).toBeNull();
});
