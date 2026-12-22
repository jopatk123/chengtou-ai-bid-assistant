import {
  deliveryLabels,
  projectInfoLabels,
  type SourceBlock,
} from "@chengtou/contracts";

const knownHeaders = new Set<string>([
  ...deliveryLabels,
  ...projectInfoLabels,
  "序号",
  "标段",
  "备注",
  "单位",
]);
/** 去掉「1.」「（一）」「一、」这类编号和结尾冒号，真实标书里标签常带编号。 */
function cleanLabel(cell: string) {
  return cell
    .trim()
    .replace(/^[（(]?[一二三四五六七八九十\d]+[)）]?\s*[、.．:：]?\s*/u, "")
    .replace(/[:：]$/u, "")
    .trim();
}
export function labeledFields<L extends string>(
  block: SourceBlock,
  labels: readonly L[],
) {
  const fields: { label: L; value: string; row?: number }[] = [];
  function add(rawLabel: string, rawValue: string, row?: number) {
    const label = labels.find((name) => name === cleanLabel(rawLabel));
    const value = rawValue.trim();
    if (label && value) fields.push({ label, value, row });
  }
  if (block.kind !== "table") {
    for (const line of block.text.split(/\r?\n/u)) {
      const match = /^\s*([^:：]+?)\s*[:：]\s*(.+?)\s*$/u.exec(line);
      if (match) add(match[1], match[2]);
      else if (block.page !== undefined) {
        const field =
          /^\s*\d+\s+(完工期|工期)\s+(.+?(?:日历日|天|个月).*)$/u.exec(line);
        if (field) add(field[1], field[2]);
      }
    }
    return fields;
  }
  const rows = block.rows ?? [];
  const header = rows[0]?.map(cleanLabel) ?? [];
  if (
    labels.some((label) => header.includes(label)) &&
    header.every(
      (cell) =>
        knownHeaders.has(cell) || labels.some((label) => label === cell),
    )
  ) {
    for (const [index, row] of rows.slice(1).entries()) {
      header.forEach((label, column) =>
        add(label, row[column] ?? "", index + 2),
      );
    }
  } else {
    for (const [index, row] of rows.entries()) {
      for (let column = 0; column + 1 < row.length; column += 2)
        add(row[column], row[column + 1], index + 1);
    }
  }
  return fields;
}
