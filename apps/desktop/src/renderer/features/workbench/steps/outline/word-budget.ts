import type { InitialOutlineProposal } from "@chengtou/contracts";

// 按评分和小节数分配，每节至少 100 字，达到上限后把余额分给其他章。
export function budgetOutline(
  proposal: InitialOutlineProposal,
  requested?: number,
) {
  const chapters = proposal.chapters.map((row) => ({
    ...row,
    chapter: { ...row.chapter },
  }));
  const rows = chapters
    .filter((row) => row.chapter.contentMode === "ai")
    .map(({ chapter, scores }) => {
      const leaves =
        chapter.sections?.reduce(
          (sum, n) => sum + Math.max(1, n.children.length),
          0,
        ) || 1;
      const points = scores.reduce((sum, s) => sum + s.points, 0);
      chapter.targetWords = leaves * 100;
      return {
        chapter,
        leaves,
        weight: leaves + Math.max(0, points),
        capacity: leaves * 9900,
      };
    });
  const leaves = rows.reduce((sum, r) => sum + r.leaves, 0);
  const total = requested ?? leaves * 800;
  const min = leaves * 100,
    max = leaves * 10000;
  const valid = Number.isSafeInteger(total) && total >= min && total <= max;
  let remaining = valid ? total - min : 0;
  while (remaining > 0) {
    const active = rows.filter((r) => r.capacity > 0);
    let weight = active.reduce((sum, r) => sum + r.weight, 0);
    for (const [index, row] of active.entries()) {
      const share = Math.min(
        row.capacity,
        remaining,
        index === active.length - 1
          ? remaining
          : Math.round((remaining * row.weight) / weight),
      );
      row.chapter.targetWords! += share;
      row.capacity -= share;
      remaining -= share;
      weight -= row.weight;
    }
  }
  return {
    min,
    max,
    valid,
    total,
    leaves,
    proposal: { ...proposal, chapters },
  };
}
