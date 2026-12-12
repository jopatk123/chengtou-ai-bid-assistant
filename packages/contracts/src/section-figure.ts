import type { AssetKind } from "./asset";

/**
 * 正文配图可用的生成方式，即 `figure` 的 `data-yb-generation`（功能需求 §5.7.1）。
 * 取值都是资源类型，绑定资源时直接作为资源类型；资信库图片和商务附件不进技术正文（架构 §12.3）。
 */
export const FIGURE_GENERATIONS = [
  "ai_image",
  "mermaid",
  "html_image",
  "original",
] as const satisfies readonly AssetKind[];

export type FigureGeneration = (typeof FIGURE_GENERATIONS)[number];

/** 配图版式比例，即 `data-yb-size`。 */
export const FIGURE_SIZES = ["square", "wide", "tall", "panorama"] as const;

export type FigureSize = (typeof FIGURE_SIZES)[number];

/** AI 图片按版式比例请求图像模型时的像素尺寸（FR-WRT-13）。 */
export const FIGURE_IMAGE_PIXELS = {
  square: "1024x1024",
  wide: "1920x1080",
  tall: "1080x1920",
  panorama: "2560x1080",
} as const satisfies Record<FigureSize, string>;

/** 图片在版式框内的适应方式，即 `data-yb-fit`。 */
export const FIGURE_FITS = ["contain", "cover"] as const;

export type FigureFit = (typeof FIGURE_FITS)[number];

function member<T extends string>(
  values: readonly T[],
  value: string,
): value is T {
  return (values as readonly string[]).includes(value);
}

export function isFigureGeneration(value: string): value is FigureGeneration {
  return member(FIGURE_GENERATIONS, value);
}

export function isFigureSize(value: string): value is FigureSize {
  return member(FIGURE_SIZES, value);
}

export function isFigureFit(value: string): value is FigureFit {
  return member(FIGURE_FITS, value);
}
