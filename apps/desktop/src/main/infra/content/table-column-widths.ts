/**
 * 表格列宽编排（M1-05-09）：按各列实际内容的显示宽度分配版心。
 * 等分会让「序号」「单位」这类窄列白占半行，而「内容」「要求」这类长列被挤得频繁折行。
 */

/** 单列占版心的下限：再窄就读不出内容。 */
export const minColumnRatio = 0.08;

/**
 * 内容宽度按这个指数压缩：长列拿得多，但不会把短列压成一条线。
 * 取 1 就是纯按比例（极端失衡），取 0 就是等分。
 */
export const columnWidthExponent = 0.75;

/** 汉字和全角符号按两个西文宽度计，其余按一个。 */
function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) width += char.codePointAt(0)! > 0x2e7f ? 2 : 1;
  return width;
}

/** 先按压缩后的内容宽度分，再把低于下限的列抬到下限，余下的按权重重分。 */
function distribute(weights: number[]): number[] {
  const ratios = weights.map(() => 0);
  const free = new Set(weights.map((_, index) => index));
  let remaining = 1;
  for (;;) {
    const total = [...free].reduce((sum, index) => sum + weights[index], 0);
    const raised = [...free].filter(
      (index) => (remaining * weights[index]) / total < minColumnRatio,
    );
    if (raised.length === 0 || free.size === raised.length) break;
    for (const index of raised) {
      ratios[index] = minColumnRatio;
      remaining -= minColumnRatio;
      free.delete(index);
    }
  }
  const total = [...free].reduce((sum, index) => sum + weights[index], 0);
  for (const index of free)
    ratios[index] = total ? (remaining * weights[index]) / total : 0;
  return ratios;
}

/**
 * 返回各列宽度（缇）。`columns[i]` 是第 i 列从上到下的单元格文本，
 * 含表头；列宽按每列最长内容分配，总和等于 `textWidth`。
 */
export function tableColumnWidths(
  columns: readonly (readonly string[])[],
  textWidth: number,
): number[] {
  const count = columns.length;
  if (!count) return [];
  const weights = columns.map(
    (cells) =>
      Math.max(1, ...cells.map((cell) => displayWidth(cell.trim()))) **
      columnWidthExponent,
  );
  const result = distribute(weights).map((ratio) =>
    Math.floor(ratio * textWidth),
  );
  // 取整余数给最后一列，避免表格比版心窄一条缝。
  const used = result.reduce((sum, width) => sum + width, 0);
  result[count - 1] += textWidth - used;
  return result;
}

/** 逐项响应表的要求列常有整段文字，按最大长度分配会把投标响应挤成每行几个字。 */
export function responseColumnWidths(
  headings: string[],
  width: number,
): number[] | undefined {
  const label = headings.join("|");
  const shares =
    label === "采购包|品目号|技术和服务要求|投标响应|是否偏离及说明"
      ? [10, 11, 42, 22, 15]
      : label === "技术和服务要求|投标响应|是否偏离及说明"
        ? [50, 30, 20]
        : null;
  if (!shares) return;
  const result = shares.map((n) => Math.floor((width * n) / 100));
  result[result.length - 1] += width - result.reduce((a, b) => a + b, 0);
  return result;
}
