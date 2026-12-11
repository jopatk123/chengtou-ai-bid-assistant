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
