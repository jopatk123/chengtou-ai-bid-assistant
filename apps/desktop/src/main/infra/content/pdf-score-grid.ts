import { groupLines, type PdfTextItem } from "./pdf-text-layout";

type Edge = { left: number; right: number; top: number; bottom: number };
type Matrix = [number, number, number, number, number, number];
type PathOps = {
  save: number;
  restore: number;
  transform: number;
  constructPath: number;
};

/** PDF 路径边框和文字常用不同单位。只接受可变换到页面坐标的水平、竖直细线。 */
export function gridEdges(
  ops: PathOps,
  list: { fnArray: number[]; argsArray: unknown[][] },
) {
  const edges: Edge[] = [];
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  list.fnArray.forEach((op, i) => {
    const args = list.argsArray[i];
    if (op === ops.save) stack.push(m);
    else if (op === ops.restore) m = stack.pop() ?? m;
    else if (op === ops.transform) {
      const [a, b, c, d, e, f] = m;
      const [x, y, u, v, h, k] = args as number[];
      m = [
        a * x + c * y,
        b * x + d * y,
        a * u + c * v,
        b * u + d * v,
        a * h + c * k + e,
        b * h + d * k + f,
      ];
    } else if (op === ops.constructPath && !m[1] && !m[2]) {
      const box = args.at(-1) as Float32Array | undefined;
      if (box?.length !== 4) return;
      const [a, , , d, e, f] = m;
      const x = box[0] * a + e,
        y = box[1] * d + f,
        u = box[2] * a + e,
        v = box[3] * d + f;
      if (Math.min(Math.abs(x - u), Math.abs(y - v)) <= 1)
        edges.push({
          left: Math.min(x, u),
          right: Math.max(x, u),
          bottom: Math.min(y, v),
          top: Math.max(y, v),
        });
    }
  });
  return edges;
}

export const scoreGridHeader = "评分项目评分因素评审内容分值";
type Page = { items: PdfTextItem[]; edges: Edge[] };
const close = (a: number, b: number) => Math.abs(a - b) < 2;
function readGrid(page: Page, headY: number, expected?: number[]) {
  const lines = page.edges
    .filter((e) => e.right - e.left > 160)
    .sort((a, b) => b.top - a.top);
  const top = lines.find(
    (line) =>
      line.top > headY &&
      (!expected ||
        (close(line.left, expected[0]) && close(line.right, expected[4]))),
  );
  if (!top) return;
  const xs = page.edges
    .filter((e) => e.top - e.bottom > 40 && close(e.top, top.top))
    .map((e) => e.left)
    .sort((a, b) => a - b);
  if (
    xs.length !== 5 ||
    !close(xs[0], top.left) ||
    !close(xs[4], top.right) ||
    expected?.some((x, i) => !close(x, xs[i]))
  )
    return;
  const separators = lines.filter(
    (e) =>
      e.top <= top.top &&
      close(e.right, xs[4]) &&
      (close(e.left, xs[0]) || close(e.left, xs[1])),
  );
  const rows: { cells: string[]; group: boolean }[] = [];
  for (let i = 1; i < separators.length; i++) {
    const upper = separators[i - 1],
      lower = separators[i];
    const contents = page.items.filter(
      (t) => t.y < upper.top && t.y >= lower.top && t.text.trim(),
    );
    if (contents.some((t) => t.x < xs[0] - 2 || t.x > xs[4])) return;
    const cells = xs.slice(0, 4).map((x, j) =>
      groupLines(contents.filter((t) => t.x >= x - 1 && t.x < xs[j + 1] - 1))
        .map((l) => l.text)
        .join("")
        .trim(),
    );
    rows.push({ cells, group: close(upper.left, xs[0]) });
    if (/^合计/u.test(cells.join("")))
      return { rows, xs, top: top.top, bottom: lower.top, total: true };
  }
  const last = separators.at(-1);
  if (!last || !rows.length || !close(last.left, xs[0])) return;
  return { rows, xs, top: top.top, bottom: last.top, total: false };
}

/** 合并单元格按完整横线分组。只有分类、各行分值和合计闭合才替换原文。 */
export function crossPageScores(first: Page, next: Page, headY: number) {
  const a = readGrid(first, headY);
  if (!a || a.total) return;
  const b = readGrid(next, 0, a.xs);
  if (!b?.total) return;
  const header = a.rows.shift()?.cells,
    total = b.rows.pop()?.cells;
  if (
    !header ||
    header.join("").replace(/\s/g, "") !== scoreGridHeader ||
    !total ||
    !b.rows.length
  )
    return;
  const tail = a.rows.at(-1),
    start = b.rows[0];
  if (!tail) return;
  if (!start.cells[3] || !tail.cells[3]) {
    for (let i = 0; i < 4; i++) tail.cells[i] += start.cells[i];
    b.rows.shift();
  } else if (!start.cells[0]) start.group = false;
  const groups: string[][][] = [];
  for (const row of [...a.rows, ...b.rows]) {
    if (row.group) groups.push([]);
    if (!groups.length) return;
    groups.at(-1)!.push(row.cells);
  }
  let sum = 0;
  for (const group of groups) {
    const label = group
      .map((row) => row[0])
      .join("")
      .replace(/\s/g, "");
    const m = /^(技术|商务|价格)部分[（(](\d+)分[）)]$/u.exec(label);
    if (!m) return;
    let subtotal = 0;
    for (const row of group) {
      if (!row[1] || !row[2] || !/^\d+(?:\.\d+)?$/u.test(row[3])) return;
      row[0] = label;
      subtotal += Number(row[3]);
    }
    if (Math.abs(subtotal - Number(m[2])) > 0.001) return;
    sum += subtotal;
  }
  if (total.join("").replace(/\s/g, "") !== "合计" + sum) return;
  return {
    top: a.top,
    firstBottom: a.bottom,
    secondTop: b.top,
    bottom: b.bottom,
    rows: [header, ...groups.flat(), total],
  };
}
