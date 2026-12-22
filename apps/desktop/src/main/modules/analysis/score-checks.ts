import type { TechnicalScores } from "@chengtou/contracts";
import { scoreHeader } from "../outline/score-header";

// 按原表比较，不能把商务分、价格分或其他表的分值一起算入技术合计。
export function scoreChecks(scores: TechnicalScores) {
  const warnings: string[] = [];
  for (const [key, source] of Object.entries(scores.sources)) {
    const rows = source.block.rows;
    const header = rows && scoreHeader(rows);
    if (!rows || !header || header.pointsCol < 0) continue;
    const items = scores.items.filter((i) => i.sourceKey === key);
    const byRow = new Map(items.map((i) => [i.row, i]));
    let mixed = false;
    const totals: number[] = [];
    for (let index = header.index + 1; index < rows.length; index++) {
      const row = rows[index];
      const name = row[header.nameCol]?.trim();
      const value = row[header.pointsCol]?.trim().replace(/\s*分$/u, "");
      const category = header.category < 0 ? "" : row[header.category]?.trim();
      if (
        /商务|报价|价格|资格/u.test(category ?? "") ||
        /价格|报价|商务分/u.test(name ?? "")
      )
        mixed = true;
      if (!name || !value || !/^\d+(?:\.\d+)?$/u.test(value)) continue;
      if (/^(总计|合计|总分)$/u.test(name)) {
        totals.push(Number(value));
        continue;
      }
      if (
        header.category >= 0 &&
        !/^技术(?:部分|评分)?(?:[（(].*[）)])?$/u.test(category ?? "")
      )
        continue;
      if (/小计|说明|备注|价格|报价|商务分/u.test(name) || !Number(value))
        continue;
      const item = byRow.get(index + 1);
      if (!item)
        warnings.push(
          `${source.label} 第 ${index + 1} 行「${name}」可能漏提，请核对原表。`,
        );
      else if (item.points !== Number(value))
        warnings.push(
          `「${item.name}」当前 ${item.points} 分，原表第 ${index + 1} 行为 ${value} 分。`,
        );
    }
    if (!mixed && totals.length === 1) {
      const sum = Number(items.reduce((s, i) => s + i.points, 0).toFixed(4));
      if (sum !== totals[0])
        warnings.push(
          `${source.label} 技术评分合计 ${sum} 分，原表合计 ${totals[0]} 分。`,
        );
    }
  }
  return warnings;
}
