import { expect, test } from "vitest";
import { budgetOutline } from "../../../apps/desktop/src/renderer/features/workbench/steps/outline/word-budget";
import { chapterDraftFromCandidate } from "@chengtou/contracts";

test("总预算按分值和小节数分配，封顶后再分配，不改变原草稿或给模板分字数", () => {
  const chapters = ["巡检方案", "质量方案", "投标函"].map((title, i) => ({
    chapter: chapterDraftFromCandidate({ id: String(i), title }),
    scores: [{ id: String(i), name: title, points: i === 0 ? 40 : 1 }],
    reason: "原文",
    added: false,
  }));
  const input = { chapters, excluded: [] };
  const result = budgetOutline(input, 17001);
  expect(result.proposal.chapters.map((c) => c.chapter.targetWords)).toEqual([
    10000,
    7001,
    undefined,
  ]);
  expect(chapters[0].chapter.targetWords).toBeUndefined();
  expect(budgetOutline(input, 199).valid).toBe(false);
  expect(budgetOutline(input, 20001).valid).toBe(false);
  expect(budgetOutline(input).total).toBe(1600);
});
