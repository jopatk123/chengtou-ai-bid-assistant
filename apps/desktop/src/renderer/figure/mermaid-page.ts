import {
  FIGURE_PADDING,
  FIGURE_PIXEL_SCALE,
  MAX_FIGURE_SOURCE_LENGTH,
  type MermaidRenderResult,
} from "@chengtou/contracts";
import mermaid from "mermaid";
import "./figure.css";

declare global {
  interface Window {
    /** 渲染一份 Mermaid 源码并返回要截取的像素尺寸。 */
    __renderMermaid?: (source: string) => Promise<MermaidRenderResult>;
    /** 等当前版面画出两帧，供主进程在改完窗口尺寸后截取。 */
    __figurePainted?: () => Promise<void>;
  }
}

// 源码来自模型：按严格模式渲染，标签用 SVG 文本而不是 HTML，放大后文字仍清晰。
mermaid.initialize({
  startOnLoad: false,
  securityLevel: "strict",
  suppressErrorRendering: true,
  htmlLabels: false,
  maxTextSize: MAX_FIGURE_SOURCE_LENGTH,
  deterministicIDSeed: "figure",
  theme: "neutral",
  fontFamily: '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif',
});

function nextFrame() {
  return new Promise<void>((done) => requestAnimationFrame(() => done()));
}

/** 图形的自然尺寸：取 viewBox，SVG 按容器宽度缩放时它仍是原始宽高。 */
function naturalSize(element: SVGSVGElement) {
  const box = element.viewBox.baseVal;
  if (box.width > 0 && box.height > 0)
    return { width: box.width, height: box.height };
  const { width, height } = element.getBoundingClientRect();
  return { width, height };
}

async function renderMermaid(source: string): Promise<MermaidRenderResult> {
  const host = document.getElementById("figure");
  if (!host) return { ok: false, error: "渲染页缺少容器。" };
  host.replaceChildren();
  if (!source.trim()) return { ok: false, error: "配图提示词为空。" };
  if (source.length > MAX_FIGURE_SOURCE_LENGTH)
    return { ok: false, error: "配图提示词过长，无法渲染。" };
  try {
    await mermaid.parse(source);
    // 渲染编号不能与容器相同：mermaid 每次渲染前会移除同编号的旧元素。
    const { svg } = await mermaid.render("mermaid-figure", source);
    host.innerHTML = svg;
    const element = host.querySelector("svg");
    if (!element) return { ok: false, error: "渲染结果缺少图形。" };
    const { width, height } = naturalSize(element);
    if (!(width > 0 && height > 0))
      return { ok: false, error: "渲染结果尺寸为空。" };
    // 按自然尺寸排版后整体放大到像素倍率，容器同步放大到截图尺寸。
    element.style.maxWidth = "none";
    element.style.width = `${width}px`;
    element.style.height = `${height}px`;
    element.style.transformOrigin = "0 0";
    element.style.transform = `scale(${FIGURE_PIXEL_SCALE})`;
    const pixels = {
      width: Math.ceil(width * FIGURE_PIXEL_SCALE + FIGURE_PADDING * 2),
      height: Math.ceil(height * FIGURE_PIXEL_SCALE + FIGURE_PADDING * 2),
    };
    host.style.width = `${pixels.width}px`;
    host.style.height = `${pixels.height}px`;
    return { ok: true, ...pixels };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Mermaid 渲染失败。",
    };
  }
}

window.__renderMermaid = renderMermaid;
window.__figurePainted = async () => {
  await nextFrame();
  await nextFrame();
};
