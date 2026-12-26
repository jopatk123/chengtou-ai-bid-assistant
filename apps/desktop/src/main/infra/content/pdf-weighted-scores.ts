import { groupLines, type PdfTextItem } from "./pdf-text-layout";

const compact = (text: string) => text.replace(/\s/gu, "");
function cell(parts: PdfTextItem[]) {
  return compact(
    groupLines(parts)
      .map((l) => l.text)
      .join(""),
  );
}

// 福建施工技术表：子项按百分制评分，B 为技术部分内部权重。
// 以表头和各行序号为锚点，不依赖页码、子项名称、行数或固定纸张宽度。
export function weightedScores(first: PdfTextItem[], next: PdfTextItem[] = []) {
  const title = first.find((i) => compact(i.text) === "技术文件评分标准表");
  if (!title) return;
  const header = first.filter(
    (i) => i.y < title.y && i.y > title.y - 5 * title.height,
  );
  const find = (label: string) => header.find((i) => compact(i.text) === label);
  const seq = find("序"),
    name = find("评审子项目名称"),
    standard = find("评审内容和标准"),
    score = find("评分（分）"),
    weight = find("权重");
  if (!seq || !name || !standard || !score || !weight) return;
  const unit = name.height;
  const bounds = [
    seq.x + unit,
    name.x + name.width + unit,
    score.x - unit,
    weight.x - unit,
  ];
  if (!unit || bounds.some((x, i) => i > 0 && x <= bounds[i - 1])) return;
  const top = score.y - unit / 2;
  const rows = [
    ["序号", "技术评分项", "评分标准", "子项目评分", "原表权重", "权重分值"],
  ];
  let sum = 0;
  for (const [page, items] of [first, next].entries()) {
    const end = items.find((i) => compact(i.text) === "评标委员会成员总评分");
    const body = items.filter(
      (i) =>
        compact(i.text) &&
        (page || i.y < top) &&
        (!end || i.y > end.y + unit / 2),
    );
    const anchors = body
      .filter((i) => i.x < bounds[0] && /^\d+$/u.test(compact(i.text)))
      .sort((a, b) => b.y - a.y);
    if (!anchors.length || anchors.length > 100) return;
    const cells = anchors.map(() =>
      Array.from({ length: 5 }, () => [] as PdfTextItem[]),
    );
    for (const item of body) {
      const row = anchors.reduce(
        (best, a, i) =>
          Math.abs(item.y - a.y) < Math.abs(item.y - anchors[best].y)
            ? i
            : best,
        0,
      );
      const column = bounds.filter((x) => item.x >= x).length;
      cells[row][column].push(item);
    }
    for (const parts of cells) {
      const [no, label, criterion, a, b] = parts.map(cell);
      const percent = /^B(\d+)=(\d+(?:\.\d+)?)%$/u.exec(b);
      if (
        no !== String(rows.length) ||
        !label ||
        !criterion ||
        !percent ||
        percent[1] !== no ||
        !Number(percent[2]) ||
        ![`A${no}(满分100分)`, `A${no}（满分100分）`].includes(a)
      )
        return;
      sum += Number(percent[2]);
      rows.push([no, label, criterion, a, b, percent[2]]);
    }
    if (end) {
      if (Math.abs(sum - 100) > 1e-6) return;
      return {
        rows,
        top: title.y - unit,
        bottom: end.y + unit / 2,
        pages: page + 1,
      };
    }
  }
}
