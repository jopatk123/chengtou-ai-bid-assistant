import type { SectionFactEvidence } from "@chengtou/contracts";

// 小表直接保留。大表优先保留全文身份信息和本章命中的事实，避免改变事实别名与引用的对应关系。
export function selectSectionFacts(
  facts: SectionFactEvidence[],
  context: string,
) {
  const limit = 24;
  if (facts.length <= limit) return facts;
  const common = new Set([
    "项目名称",
    "项目编号",
    "采购人",
    "投标人名称",
    "企业名称",
    "项目负责人姓名",
    "项目经理姓名",
    "服务地点",
    "服务期限",
    "工期",
    "质量标准",
  ]);
  const terms = new Set(
    Array.from(context.matchAll(/(?=([\p{L}\p{N}]{2}))/gu), (m) => m[1]),
  );
  function score({ label, groupTitle }: SectionFactEvidence) {
    if (common.has(label)) return 100;
    if (context.includes(label)) return 80;
    if (groupTitle.length >= 2 && context.includes(groupTitle)) return 70;
    const matches = Array.from(
      label.matchAll(/(?=([\p{L}\p{N}]{2}))/gu),
      (m) => m[1],
    ).filter((term) => terms.has(term));
    return Math.min(60, matches.length * 4);
  }
  const ranked = facts
    .map((fact, index) => ({ index, score: score(fact) }))
    .sort((a, b) => b.score - a.score);
  const keep = new Set(ranked.slice(0, limit).map((row) => row.index));
  return facts.filter((_, index) => keep.has(index));
}
