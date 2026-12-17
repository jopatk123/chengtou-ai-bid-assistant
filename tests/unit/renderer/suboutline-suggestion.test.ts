import { expect, test } from "vitest";
import { suggestSuboutline } from "../../../apps/desktop/src/renderer/features/workbench/steps/outline/suboutline-suggestion";

test("优先采用已有评分名称，字数不足整节时仍为剩余内容留出小节", () => {
  expect(suggestSuboutline(1_701, 850, ["巡检", "巡检", "复核"])).toEqual({
    leaves: 3,
    nodes: [
      { title: "巡检", children: [] },
      { title: "复核", children: [] },
      { title: "需求理解与实施目标", children: [] },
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

test("重新生成建议时保留同一路径的节点及正文关联", () => {
  const confirmed = [
    {
      id: "group",
      title: "第1阶段实施安排",
      children: [{ id: "leaf", title: "复核" }],
    },
    {
      id: "other",
      title: "第2阶段实施安排",
      children: [{ id: "other-leaf", title: "巡检" }],
    },
  ];
  const result = suggestSuboutline(700, 100, ["巡检", "复核"], confirmed);
  expect(result?.nodes[0].id).toBe("group");
  expect(result?.nodes[0].children.slice(0, 2)).toEqual([
    { title: "巡检" },
    { id: "leaf", title: "复核" },
  ]);
  expect(
    suggestSuboutline(100, 100, ["第2阶段实施安排"], confirmed)?.nodes,
  ).toEqual([{ id: "other", title: "第2阶段实施安排", children: [] }]);
});
