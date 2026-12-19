import { FACT_PLACEHOLDER } from "@chengtou/contracts";

const header = "采购包|品目号|技术和服务要求|投标响应|是否偏离及说明";
function cells(line: string) {
  const parts = line.trim().split("|");
  if (parts.length !== 7 || parts[0] || parts[6]) return [];
  return parts.slice(1, -1).map((c) => c.trim());
}

/** 只编辑程序生成的单张完整响应表。混包、已分项、表格边界不清时保留逐行编辑。 */
export function responseIdentifiers(markdown: string) {
  const lines = markdown.split("\n");
  if (
    lines[0]?.trim() !== "表：技术和服务要求响应表" ||
    cells(lines[1] ?? "").join("|") !== header
  )
    return;
  const divider = cells(lines[2] ?? "");
  if (!divider.length || !divider.every((c) => /^---+$/u.test(c))) return;
  const body = lines.slice(3);
  if (!body.at(-1)?.trim()) body.pop();
  const rows = body.map(cells);
  if (
    rows.length < 2 ||
    rows.some(
      (r) => !r.length || !/^【\s*[★▲]?\s*评审项\s*\d+\s*】/u.test(r[2]),
    )
  )
    return;
  if (
    new Set(rows.map((r) => r[0])).size !== 1 ||
    new Set(rows.map((r) => r[1])).size !== 1
  )
    return;
  const column =
    rows[0][0] === FACT_PLACEHOLDER
      ? 0
      : rows[0][1] === FACT_PLACEHOLDER ||
          /^\d+-\d+【待复核】$/u.test(rows[0][1])
        ? 1
        : null;
  if (column === null) return;
  return {
    label: column === 0 ? "采购包" : "品目号",
    count: rows.length,
    fill(value: string) {
      const code = value.trim();
      if (!/^[\p{L}\p{N}（）().、/ -]{1,60}$/u.test(code)) return;
      const copy = [...lines];
      rows.forEach((_, i) => {
        const parts = lines[i + 3].split("|");
        parts[column + 1] = parts[column + 1].replace(rows[0][column], code);
        copy[i + 3] = parts.join("|");
      });
      return copy.join("\n");
    },
  };
}
