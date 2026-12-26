import { weightedScores } from "./pdf-weighted-scores";
import { gridEdges, crossPageScores, scoreGridHeader } from "./pdf-score-grid";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import type { SourceBlock } from "@chengtou/contracts";
import { SourceReadError } from "../../modules/ingest/source-format";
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

export async function loadPdfjs(): Promise<PdfjsModule> {
  cached ??= (async () => {
    const module = await import("pdfjs-dist/legacy/build/pdf.mjs");
    // Node 下没有浏览器 Worker，指向包内的 worker 文件跑假 worker。
    // 打包环境若不带这个文件，退回 pdfjs 自带的兜底路径，错误由调用方转成可读提示，
    // 不会把导入流程带崩。M1-10-04 打包时须把 pdfjs-dist 一并带进安装包
    // （外部化依赖或 asarUnpack）。
    try {
      const require = createRequire(import.meta.url);
      // pdfjs 用动态 import 加载 worker，Windows 盘符路径不是合法 ESM 说明符，须转成 file URL。
      module.GlobalWorkerOptions.workerSrc = pathToFileURL(
        require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs"),
      ).href;
    } catch {
      module.GlobalWorkerOptions.workerSrc = "";
    }
    return module;
  })();
  return cached;
}

function itemsOfPage(content: { items: unknown[] }): PdfTextItem[] {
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
  return items;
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
    const blocks: SourceBlock[] = [];
    let below = Infinity;
    for (let page = 1; page <= document.numPages; page += 1) {
      const proxy = await document.getPage(page);
      const content = await proxy.getTextContent();
      const items = itemsOfPage(content);
      const lines = groupLines(items).filter((l) => l.y < below);
      below = Infinity;
      const footerTop = proxy.view[1] + (proxy.view[3] - proxy.view[1]) * 0.1;
      if (
        lines.some((l) => l.text.replace(/\s/gu, "") === "技术文件评分标准表")
      ) {
        const next =
          page < document.numPages
            ? await document.getPage(page + 1)
            : undefined;
        const table = weightedScores(
          items,
          next ? itemsOfPage(await next.getTextContent()) : [],
        );
        if (table) {
          for (const block of layoutBlocks(
            lines.filter((l) => l.y >= table.top),
            footerTop,
          ))
            blocks.push({ ...block, ordinal: blocks.length, page });
          blocks.push({
            ordinal: blocks.length,
            page,
            pageEnd: page + table.pages - 1,
            kind: "table",
            rows: table.rows,
            text: table.rows.map((r) => r.join(" | ")).join("\n"),
          });
          if (table.pages === 2) below = table.bottom;
          else
            for (const block of layoutBlocks(
              lines.filter((l) => l.y < table.bottom),
              footerTop,
            ))
              blocks.push({ ...block, ordinal: blocks.length, page });
          proxy.cleanup();
          continue;
        }
      }
      const header = lines.find(
        (l) => l.text.replace(/\s/gu, "") === scoreGridHeader,
      );
      if (header && page < document.numPages) {
        const next = await document.getPage(page + 1);
        const nextItems = itemsOfPage(await next.getTextContent());
        // 边框是可选信息。图形流损坏时，保留已能读取的文字层。
        const borders = async (page: typeof proxy) => {
          try {
            return gridEdges(pdfjs.OPS, await page.getOperatorList());
          } catch {
            return [];
          }
        };
        const table = crossPageScores(
          { items, edges: await borders(proxy) },
          {
            items: nextItems,
            edges: await borders(next),
          },
          header.y,
        );
        if (table) {
          const first = layoutBlocks(
            lines.filter((l) => l.y >= table.top),
            footerTop,
          );
          const end = layoutBlocks(
            lines.filter((l) => l.y < table.firstBottom),
            footerTop,
          );
          const startNext = layoutBlocks(
            groupLines(nextItems).filter((l) => l.y >= table.secondTop),
          );
          if (!end.length && !startNext.length) {
            for (const block of first)
              blocks.push({ ...block, ordinal: blocks.length, page });
            blocks.push({
              ordinal: blocks.length,
              page,
              pageEnd: page + 1,
              kind: "table",
              rows: table.rows,
              text: table.rows.map((row) => row.join(" | ")).join("\n"),
            });
            below = table.bottom;
            proxy.cleanup();
            continue;
          }
        }
      }
      proxy.cleanup();
      for (const block of layoutBlocks(lines, footerTop))
        blocks.push({ ...block, ordinal: blocks.length, page });
    }
    if (!blocks.length) throw new SourceReadError("NoTextError");
    return blocks;
  } finally {
    await document.cleanup();
    await task.destroy();
  }
}
