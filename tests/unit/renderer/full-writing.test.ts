import { expect, test, vi } from "vitest";
import {
  adoptEmptySections,
  prepareFullWriting,
  unwritten,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/writing/full-writing";
import type { SectionBatchCandidate } from "@chengtou/contracts";

const base: SectionBatchCandidate = {
  chapterId: "a",
  title: "实施",
  number: "1",
  hasBody: false,
  running: false,
  hasCandidate: false,
  status: "ready",
  reviewKey: "review",
  reviewReasons: [],
};
test("生成全文跳过有正文、有效候选和运行中的小节，只补没有计划的空白节", async () => {
  const blocked = {
    ...base,
    status: "blocked" as const,
    reason: "plan_required" as const,
  };
  expect(
    unwritten([
      base,
      { ...base, hasBody: true },
      { ...base, hasCandidate: true },
      { ...base, running: true },
    ]),
  ).toEqual([base]);
  const saveSectionPlan = vi.fn();
  const readSectionBatchPreview = vi
    .fn()
    .mockResolvedValueOnce([blocked, { ...blocked, chapterId: "b" }])
    .mockResolvedValue([base]);
  const readSectionPlan = vi
    .fn()
    .mockResolvedValueOnce({
      review: {
        status: "ready",
        basisKey: "key",
        suggestion: { focus: "实施" },
      },
    })
    .mockResolvedValueOnce({ saved: { id: "manual" } });
  const result = await prepareFullWriting(
    { readSectionBatchPreview, saveSectionPlan, readSectionPlan },
    "p",
  );
  expect(result.ready).toEqual([base]);
  expect(saveSectionPlan).toHaveBeenCalledExactlyOnceWith("p", "a", {
    expectedPlanId: null,
    basisKey: "key",
    plan: { focus: "实施" },
  });
});
test("批量采用跳过异常和有正文的小节，版本冲突不影响其他节", async () => {
  const one = { ...base, hasCandidate: true, currentCandidateId: "v" };
  const adoptSectionModel = vi
    .fn()
    .mockRejectedValueOnce(new Error("变更"))
    .mockResolvedValue({});
  expect(
    await adoptEmptySections({ adoptSectionModel }, "p", [
      one,
      { ...one, hasBody: true },
      { ...one, running: true },
      { ...one, reviewReasons: ["待填"] },
      { ...one, chapterId: "b" },
    ]),
  ).toEqual({ adopted: 1, failed: ["实施"] });
  expect(adoptSectionModel).toHaveBeenCalledTimes(2);
  expect(adoptSectionModel).toHaveBeenLastCalledWith("p", "b", {
    candidateId: "v",
    expectedBodyId: null,
  });
});
