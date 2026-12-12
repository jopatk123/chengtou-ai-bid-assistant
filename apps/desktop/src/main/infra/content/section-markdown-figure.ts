import {
  FIGURE_FITS,
  FIGURE_GENERATIONS,
  FIGURE_SIZES,
  isAssetId,
  isFigureFit,
  isFigureGeneration,
  isFigureSize,
} from "@chengtou/contracts";

type Figure =
  | { ok: true; attributes: string; body: string; next: number }
  | { ok: false; line: number; message: string };

const field = /^(生成|尺寸|适应|资源|提示)：(.*)$/;

/**
 * 「图：图注」起始的配图块：生成、尺寸、适应、提示各写一行，资源编号由程序写入、可省略。
 * 块以空行结束；图注同时作为图片说明。字段按固定顺序输出，值只取规定的词汇。
 */
export function readMarkdownFigure(
  lines: string[],
  start: number,
  plain: (text: string) => string | null,
  literal: (text: string) => string | null,
): Figure {
  const fail = (index: number, message: string): Figure => ({
    ok: false,
    line: Math.min(index + 1, lines.length),
    message,
  });
  const caption = plain(lines[start].slice("图：".length).trim());
  if (!caption) return fail(start, "图注须包含纯文字。");

  let generation: string | undefined;
  let size: string | undefined;
  let fit: string | undefined;
  let asset: string | undefined;
  let prompt: string | undefined;
  const seen = new Set<string>();
  let next = start + 1;
  for (; next < lines.length && /[^ \t]/.test(lines[next]); next++) {
    const match = field.exec(lines[next]);
    if (!match)
      return fail(
        next,
        "配图块只允许「生成：」「尺寸：」「适应：」「资源：」「提示：」字段，且块后须留空行。",
      );
    const [, name, raw] = match;
    const value = raw.trim();
    if (seen.has(name)) return fail(next, `「${name}：」只能出现一次。`);
    seen.add(name);
    if (name === "生成") {
      if (!isFigureGeneration(value))
        return fail(next, `生成方式须为 ${FIGURE_GENERATIONS.join("、")}。`);
      generation = value;
    } else if (name === "尺寸") {
      if (!isFigureSize(value))
        return fail(next, `尺寸须为 ${FIGURE_SIZES.join("、")}。`);
      size = value;
    } else if (name === "适应") {
      if (!isFigureFit(value))
        return fail(next, `适应方式须为 ${FIGURE_FITS.join("、")}。`);
      fit = value;
    } else if (name === "资源") {
      if (!isAssetId(value)) return fail(next, "资源编号无效。");
      asset = value;
    } else {
      const text = literal(value);
      if (!text) return fail(next, "提示词须包含可写入文档的文字。");
      prompt = text;
    }
  }
  if (!generation || !size || !fit || !prompt)
    return fail(start, "配图须写明生成、尺寸、适应和提示。");

  // 属性值里不能出现裸引号，图注原样进入文本，图注作图片说明时改写成字符引用。
  const alt = caption.replaceAll('"', "&quot;").replaceAll("'", "&apos;");
  const reference = asset ? ` data-yb-asset-ref="${asset}"` : "";
  return {
    ok: true,
    attributes: ` data-yb-generation="${generation}" data-yb-size="${size}" data-yb-fit="${fit}"`,
    body:
      `<template data-yb-role="prompt">${prompt}</template>` +
      `<img alt="${alt}"${reference}>` +
      `<figcaption>${caption}</figcaption>`,
    next,
  };
}

export type MarkdownFigureBlock = {
  /** 「图：」所在的行号，从 1 起。 */
  line: number;
  /** 字段行之后的位置（行下标，从 0 起）；新的字段行写在这里。 */
  end: number;
  /** 块内已写的资源编号；没写时为空。 */
  assetId: string | null;
};

/** 保留换行符的逐行切分：行尾是 `\r\n`、`\n` 或 `\r`。 */
function linesWithEnding(markdown: string): string[] {
  return markdown.match(/[^\r\n]*(?:\r\n?|\n|$)/g) ?? [];
}

/**
 * 已通过转换的 Markdown 里的配图块：按出现顺序给出行号、块尾和已写的资源编号。
 * 只认已校验的结构：「图：」行起始，字段行直到空行或文末。
 */
export function readMarkdownFigureBlocks(
  markdown: string,
): MarkdownFigureBlock[] {
  const source = linesWithEnding(markdown);
  const blocks: MarkdownFigureBlock[] = [];
  for (let index = 0; index < source.length; index++) {
    if (!source[index].startsWith("图：")) continue;
    let end = index + 1;
    let assetId: string | null = null;
    for (; end < source.length && /[^ \t\r\n]/.test(source[end]); end++) {
      if (source[end].startsWith("资源："))
        assetId = source[end].slice("资源：".length).trim();
    }
    blocks.push({ line: index + 1, end, assetId });
    index = end - 1;
  }
  return blocks;
}

/**
 * 给尚未写「资源：」的配图块各补一行；编号按配图出现顺序依次写入，
 * 其余内容（含换行符）原样保留。
 */
export function writeMarkdownFigureAssets(
  markdown: string,
  assetIds: readonly string[],
): string {
  const source = linesWithEnding(markdown);
  const unbound = readMarkdownFigureBlocks(markdown).filter(
    (block) => block.assetId === null,
  );
  if (unbound.length !== assetIds.length)
    throw new Error("配图块与资源编号数量不一致。");
  // 从后往前插入，前面的行下标不受影响。
  for (let index = unbound.length - 1; index >= 0; index--) {
    const { end } = unbound[index];
    // 新行沿用块尾行的换行符；块尾行在文末、没有换行符时，由新行自带换行。
    const ending = /(?:\r\n?|\n)$/.exec(source[end - 1])?.[0];
    const line = `资源：${assetIds[index]}`;
    source.splice(end, 0, ending ? line + ending : "\n" + line);
  }
  return source.join("");
}
