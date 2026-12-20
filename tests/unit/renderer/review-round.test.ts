import { expect, test, vi } from "vitest";
import type { FinalPlan, TrialFinding } from "@chengtou/contracts";
import {
  compareScores,
  reassessFinal,
} from "../../../apps/desktop/src/renderer/features/workbench/steps/export/reassess-final";
function plan(keys: string[]): FinalPlan {
  return {
    key: keys.join(""),
    changes: [],
    confirmations: [],
    criteria: keys.map((inputKey, i) => ({
      inputKey,
      id: String(i),
      name: "项目" + i,
      titles: [],
      points: 3,
      evidence: [],
      criterion: "方案",
    })),
  };
}
function finding(id: string, score: number | null): TrialFinding {
  return {
    id,
    status: "partial",
    score,
    changes: [],
    gap: "缺少操作说明" + id,
    quote: "现场",
  };
}
test("仅复评已评且变化的依据，失败不冒用旧分，未估分不参与比较", async () => {
  const review = vi.fn(async ({ id }: { id: string }) => {
    if (id === "2") throw Error("模拟断网");
    return finding(id, id === "3" ? null : 2);
  });
  const r = await reassessFinal(
    plan(["a", "b", "c", "d"]),
    plan(["a", "B", "C", "D", "new"]),
    [finding("0", 1), finding("1", 1), finding("2", 2), finding("3", 1)],
    review,
  );
  expect(review).toHaveBeenCalledTimes(3);
  expect(review).toHaveBeenCalledWith(
    expect.objectContaining({ id: "1" }),
    "缺少操作说明1",
  );
  expect(r.results.map((x) => x.score)).toEqual([1, 2, null]);
  expect(r.errors).toHaveLength(1);
  expect(compareScores(r.previous, r.results)).toEqual({
    count: 1,
    before: 1,
    after: 2,
    excluded: 2,
  });
});
