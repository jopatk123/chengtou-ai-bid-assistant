/**
 * 按块号从 DOCX 正文切出子集，生成仍可被 Word/WPS 打开的独立文档。
 *
 * 块序号与 `extractBlocks` / `documentBlockRanges` 对齐：空顶层段落不占号，
 * 表格整表一块。切出的正文保留原 WordML，并尽量保留原样式与被引用的媒体。
 */
import { posix } from "node:path";
import JSZip from "jszip";
import type { SourceBlock } from "@chengtou/contracts";
import { documentBlockRanges, rangeText } from "../business/business-fill-docx";
import { extractBlocks } from "../../infra/content/docx-blocks";

const BODY_OPEN = /<w:body(?:\s[^>]*)?>/;
const SECT_PR = /<w:sectPr\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:sectPr>)/;
const CHAPTER = /^第[一二三四五六七八九十百零〇两\d０-９]+([章节篇])/u;

export interface DocxSliceRange {
  startBlock: number;
  endBlock: number;
  title: string;
}

/** 跳过目录页码、表格和正文中的交叉引用，遇到下一章即止。 */
export function findBidFormatRange(
  blocks: SourceBlock[],
): DocxSliceRange | null {
  return findBidFormatRanges(blocks).at(-1) ?? null;
}

export function findBidFormatRanges(blocks: SourceBlock[]) {
  const candidates = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => {
      const key = block.text.replace(/\s/g, "");
      return (
        block.kind !== "table" &&
        /^[:：、.．]?(?:投标|响应|报价)文件(?:的)?(?:组成及)?格式(?:[（(].+[）)])?$/.test(
          key.replace(CHAPTER, ""),
        )
      );
    });
  return candidates
    .map((item) => chapterRangeAt(blocks, item.index))
    .filter((range) => range.endBlock > range.startBlock + 1);
}

export function chapterRangeAt(
  blocks: SourceBlock[],
  index: number,
): DocxSliceRange {
  const block = blocks[index];
  const unit = CHAPTER.exec(block.text.replace(/\s/g, ""))?.[1] ?? "章";
  const end = blocks.findIndex((next, i) => {
    if (i <= index || next.kind === "table") return false;
    const title = next.text.replace(/\s/g, "");
    const chapter = CHAPTER.exec(title);
    return (
      (chapter?.[1] === unit &&
        !/[，。；]/.test(title) &&
        title.length <= 50) ||
      (!chapter &&
        block.level !== undefined &&
        next.level !== undefined &&
        next.level <= block.level)
    );
  });
  return {
    startBlock: index,
    endBlock: end < 0 ? blocks.length : end,
    title: block.text.trim(),
  };
}

/**
 * 按半开区间 `[startBlock, endBlock)` 切出正文。
 * 区间非法或块结构对不上时抛错，避免写出残缺模版。
 */
export async function sliceDocxByBlocks(
  buffer: Buffer,
  startBlock: number,
  endBlock: number,
): Promise<Buffer> {
  if (
    !Number.isInteger(startBlock) ||
    !Number.isInteger(endBlock) ||
    startBlock < 0 ||
    endBlock <= startBlock
  )
    throw new Error("抽章块范围无效。");

  const zip = await JSZip.loadAsync(buffer);
  const document = zip.file("word/document.xml");
  if (!document) throw new Error("原件缺少 word/document.xml，无法抽章。");
  const xml = await document.async("string");
  const open = BODY_OPEN.exec(xml);
  if (!open) throw new Error("原件缺少 w:body，无法抽章。");
  const bodyClose = xml.lastIndexOf("</w:body>");
  if (bodyClose < 0) throw new Error("原件 w:body 未闭合，无法抽章。");

  const all = documentBlockRanges(xml);
  const ranges = all.filter(
    (range) => range.kind === "table" || rangeText(xml, range).trim() !== "",
  );
  const blocks = await extractBlocks(buffer);
  if (ranges.length !== blocks.length)
    throw new Error("原件块结构与 XML 不一致，拒绝抽章以免切错位置。");
  if (endBlock > ranges.length)
    throw new Error(
      `抽章范围超出正文（共 ${ranges.length} 块，请求到第 ${endBlock} 块）。`,
    );

  // 空段、分页与独立图片不占块号，但属于所选章节。
  const selected = all.slice(
    ranges[startBlock].ordinal,
    ranges[endBlock]?.ordinal,
  );
  const bodyInner = selected
    .map((range) => xml.slice(range.start, range.end))
    .join("");
  const after = xml.slice(selected[selected.length - 1].end, bodyClose);
  const sect = SECT_PR.exec(after)?.[0] ?? defaultSectPr();
  const next =
    xml.slice(0, open.index + open[0].length) +
    bodyInner +
    sect +
    xml.slice(bodyClose);

  zip.file("word/document.xml", next, {
    date: document.date,
    createFolders: false,
  });

  await pruneUnusedMedia(zip, next);

  return Buffer.from(
    await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }),
  );
}

function defaultSectPr(): string {
  return `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;
}

/** 去掉正文不再引用的图片关系与媒体文件，缩小抽章结果。 */
async function pruneUnusedMedia(zip: JSZip, documentXml: string) {
  const relsFile = zip.file("word/_rels/document.xml.rels");
  if (!relsFile) return;
  const rels = await relsFile.async("string");
  const used = new Set(
    [
      ...documentXml.matchAll(/\br:(?:embed|id|link)\s*=\s*["']([^"']+)["']/g),
    ].map((match) => match[1]),
  );
  const removed = new Set<string>();
  const retained = new Set<string>();
  // 页眉、页脚等部件可能与正文共用同一媒体文件。
  function targetPath(file: string, tag: string) {
    const target = /\bTarget\s*=\s*["']([^"']+)["']/.exec(tag)?.[1];
    if (!target || /TargetMode\s*=\s*["']External/.test(tag)) return;
    return posix
      .resolve("/", posix.dirname(posix.dirname(file)), target)
      .slice(1);
  }
  const relation = /<Relationship\b[^>]*\/>/g;
  const next = rels.replace(relation, (tag) => {
    const id = /\bId\s*=\s*["']([^"']+)["']/.exec(tag)?.[1];
    const path = targetPath(relsFile.name, tag);
    if (!path) return tag;
    if (
      id &&
      !used.has(id) &&
      /\/image["']/.test(tag) &&
      path.startsWith("word/media/")
    ) {
      removed.add(path);
      return "";
    }
    retained.add(path);
    return tag;
  });
  if (!removed.size) return;
  for (const file of zip.file(/\.rels$/)) {
    if (file.name === relsFile.name) continue;
    for (const [tag] of (await file.async("string")).matchAll(relation)) {
      const path = targetPath(file.name, tag);
      if (path) retained.add(path);
    }
  }
  zip.file(relsFile.name, next, { date: relsFile.date, createFolders: false });
  for (const path of removed) if (!retained.has(path)) zip.remove(path);
}
