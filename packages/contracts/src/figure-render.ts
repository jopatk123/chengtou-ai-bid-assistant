/**
 * 隐藏渲染窗口与主进程之间的约定（架构 §11.4）。
 * 页面把源码渲染成矢量图并按像素倍率排好版，返回要截取的像素尺寸；主进程按该尺寸截取 PNG。
 */

/** Mermaid 按约 680 设计宽度排版，按 3 倍像素落盘，Word 里放大后仍然清晰。 */
export const FIGURE_PIXEL_SCALE = 3;

/** 图形四周留白（像素），避免线条贴着图片边缘。 */
export const FIGURE_PADDING = 8;

/** 源码长度上限；超长的源码不进入渲染。 */
export const MAX_FIGURE_SOURCE_LENGTH = 20_000;

/** 截图单边像素上限；超出时按渲染失败处理，不生成超大的位图。 */
export const MAX_FIGURE_PIXELS = 16_384;

export type MermaidRenderResult =
  { ok: true; width: number; height: number } | { ok: false; error: string };
