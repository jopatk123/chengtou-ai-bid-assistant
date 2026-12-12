import { createRequire } from "node:module";
import type { SourceBlock } from "@chengtou/contracts";
import { SourceReadError } from "../../source-format";
import {
  canonicalIdeographs,
  groupLines,
  layoutBlocks,
  type PdfTextItem,
} from "./pdf-text-layout";

/**
 * PDF → 块。用 pdfjs 取文字层，交给 `pdf-text-layout` 重建段落。
 *
 * 只读文字层，不渲染、不 OCR：扫描件没有文字层时明确报错，让用户换文字版，
 * 而不是导入一堆空块。文本按页面顺序拼接成一条流，块序号在文件内连续。
 */

type PdfjsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

let cached: Promise<PdfjsModule> | undefined;

async function loadPdfjs(): Promise<PdfjsModule> {
  cached ??= (async () => {
    const module = await import("pdfjs-dist/legacy/build/pdf.mjs");
    // Node 下没有浏览器 Worker，指向包内的 worker 文件跑假 worker。
    // 打包环境若不带这个文件，退回 pdfjs 自带的兜底路径，错误由调用方转成可读提示，
    // 不会把导入流程带崩。M1-10-04 打包时须把 pdfjs-dist 一并带进安装包
    // （外部化依赖或 asarUnpack）。
    try {
      const require = createRequire(import.meta.url);
      module.GlobalWorkerOptions.workerSrc =
        require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
    } catch {
      module.GlobalWorkerOptions.workerSrc = "";
    }
    return module;
  })();
  return cached;
}

interface PdfPageText {
  page: number;
  items: PdfTextItem[];
}

function itemsOfPage(content: { items: unknown[] }, page: number): PdfPageText {
  const items: PdfTextItem[] = [];
  for (const raw of content.items) {
    const item = raw as {
      str?: string;
      transform?: number[];
      width?: number;
      height?: number;
    };
    if (typeof item.str !== "string" || !item.transform) continue;
    const [, , , d, e, f] = item.transform;
    items.push({
      text: canonicalIdeographs(item.str),
      x: e,
      y: f,
      width: item.width ?? 0,
      height: Math.abs(d) || item.height || 0,
    });
  }
  return { page, items };
}

export async function extractPdfBlocks(buffer: Buffer): Promise<SourceBlock[]> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    // 本地文件：不取外部资源，也不嵌入字体（只读文字层）。
    useWorkerFetch: false,
    disableFontFace: true,
    verbosity: 0,
  });
  let document;
  try {
    document = await task.promise;
  } catch (error) {
    await task.destroy();
    throw error;
  }
  try {
    const pages: PdfPageText[] = [];
    for (let page = 1; page <= document.numPages; page += 1) {
      const proxy = await document.getPage(page);
      const content = await proxy.getTextContent();
      pages.push(itemsOfPage(content, page));
      proxy.cleanup();
    }
    const blocks: SourceBlock[] = [];
    for (const { page, items } of pages) {
      const lines = groupLines(items);
      for (const block of layoutBlocks(lines))
        blocks.push({ ...block, ordinal: blocks.length, page });
    }
    if (!blocks.length) throw new SourceReadError("NoTextError");
    return blocks;
  } finally {
    await document.cleanup();
    await task.destroy();
  }
}
