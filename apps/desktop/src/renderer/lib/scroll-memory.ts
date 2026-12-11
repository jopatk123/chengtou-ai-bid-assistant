import { useLayoutEffect, useRef } from "react";

const PREFIX = "scroll:";

function readOffset(key: string): number {
  try {
    const value = Number(localStorage.getItem(`${PREFIX}${key}`));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function writeOffset(key: string, value: number) {
  try {
    localStorage.setItem(`${PREFIX}${key}`, String(Math.round(value)));
  } catch {
    // 本机存储不可用时不记录位置。
  }
}

/**
 * 记住滚动位置，重新打开时恢复一次（M1-09-07）。
 * 内容稍后才渲染或窗口变大时，等可滚动高度足够再恢复；用户先手动滚动则放弃恢复，以用户位置为准。
 */
export function useScrollMemory<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !key) return;
    const target = readOffset(key);
    let pending = target > 0;
    let frame = 0;
    const mutations = new MutationObserver(() => restore());
    const resizes = new ResizeObserver(() => restore());
    const stop = () => {
      mutations.disconnect();
      resizes.disconnect();
    };
    const restore = () => {
      if (!pending || node.scrollHeight - node.clientHeight < target) return;
      node.scrollTop = target;
      pending = false;
      stop();
    };
    const onScroll = () => {
      pending = false;
      stop();
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        writeOffset(key, node.scrollTop);
      });
    };
    node.addEventListener("scroll", onScroll, { passive: true });
    if (pending) {
      restore();
      if (pending) {
        mutations.observe(node, { childList: true, subtree: true });
        resizes.observe(node);
      }
    }
    return () => {
      node.removeEventListener("scroll", onScroll);
      stop();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [key]);
  return ref;
}
