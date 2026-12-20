import type {
  FinalPlan,
  ReviewCriterion,
  TrialFinding,
} from "@chengtou/contracts";

export type ReviewRound = {
  results: TrialFinding[];
  previous: TrialFinding[];
  errors: string[];
  changed: number;
};

// 只复评用户已评过且材料变化的项目。每次保存最多复评一轮，下一轮建议仍需用户选择。
export async function reassessFinal(
  before: FinalPlan,
  after: FinalPlan,
  prior: TrialFinding[],
  review: (item: ReviewCriterion, previousGap: string) => Promise<TrialFinding>,
) {
  const round: ReviewRound = {
    results: [],
    previous: [],
    errors: [],
    changed: 0,
  };
  for (const c of after.criteria) {
    const old = prior.find((r) => r.id === c.id);
    if (!old) continue;
    if (before.criteria.find((i) => i.id === c.id)?.inputKey === c.inputKey) {
      round.results.push(old);
      continue;
    }
    round.changed++;
    round.previous.push(old);
    try {
      round.results.push(await review(c, old.gap));
    } catch {
      round.errors.push(
        c.name + " · 正文已保存，复评失败。重新点击逐项评审可重试。",
      );
    }
  }
  return round;
}

// 只比较两轮都能估分的条目，避免证据不足造成分母变化被误解为扣分。
export function compareScores(
  previous: TrialFinding[],
  current: TrialFinding[],
) {
  const comparable = previous.flatMap((p) => {
    const r = current.find((x) => x.id === p.id);
    return p.score !== null && r && r.score !== null
      ? [{ before: p.score, after: r.score }]
      : [];
  });
  const sum = (key: "before" | "after") =>
    Number(comparable.reduce((n, c) => n + c[key], 0).toFixed(2));
  return {
    count: comparable.length,
    before: sum("before"),
    after: sum("after"),
    excluded: previous.length - comparable.length,
  };
}
