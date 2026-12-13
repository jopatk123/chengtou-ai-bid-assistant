/**
 * 按块号从 DOCX 正文切出子集，生成仍可被 Word/WPS 打开的独立文档。
 *
 * 块序号与 `extractBlocks` / `documentBlockRanges` 对齐：空顶层段落不占号，
 * 表格整表一块。切出的正文保留原 WordML，并尽量保留原样式与被引用的媒体。
 */
import JSZip from "jszip";
import type { SourceBlock } from "@chengtou/contracts";
import { documentBlockRanges, rangeText } from "../business/business-fill-docx";
import { extractBlocks } from "../../infra/content/docx-blocks";

const BODY_OPEN = /<w:body(?:\s[^>]*)?>/;
const SECT_PR = /<w:sectPr\b[\s\S]*?<\/w:sectPr>/;
const EMBED_RID = /r:embed="(rId\d+)"/g;

export interface DocxSliceRange {
  startBlock: number;
  endBlock: number;
  title: string;
}

/** 去掉目录页码尾巴，便于和正文标题比对。 */
function formatTitleKey(text: string): string {
  return text
    .replace(/\t+\d+\s*$/u, "")
    .replace(/[\s\u3000]/g, "")
    .trim();
}

/** 在标准化块里找「投标文件格式」章，找不到返回 null。 */
export function findBidFormatRange(
  blocks: SourceBlock[],
): DocxSliceRange | null {
  const candidates = blocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => {
      const key = formatTitleKey(block.text);
      return (
        key.includes("投标文件格式") &&
        (block.kind === "heading" ||
          /^第.+[章节篇]/.test(key) ||
          key.length <= 20)
      );
    });
  if (!candidates.length) return null;
  // 目录常先出现「第七章 …\t页码」，正文标题样式或更靠后的命中优先。
  const chosen =
    candidates.find(({ block }) => block.kind === "heading") ??
    [...candidates]
      .reverse()
      .find(({ block }) => !/\t\d+\s*$/u.test(block.text)) ??
    candidates[candidates.length - 1];
  return {
    startBlock: chosen.index,
    endBlock: blocks.length,
    title: chosen.block.text.replace(/\t+\d+\s*$/u, "").trim(),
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

  const ranges = documentBlockRanges(xml)
    .filter(
      (range) => range.kind === "table" || rangeText(xml, range).trim() !== "",
    )
    .map((range, ordinal) => ({ ...range, ordinal }));
  const blocks = await extractBlocks(buffer);
  if (ranges.length !== blocks.length)
    throw new Error("原件块结构与 XML 不一致，拒绝抽章以免切错位置。");
  if (endBlock > ranges.length)
    throw new Error(
      `抽章范围超出正文（共 ${ranges.length} 块，请求到第 ${endBlock} 块）。`,
    );

  const selected = ranges.slice(startBlock, endBlock);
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
  const used = new Set<string>();
  for (const match of documentXml.matchAll(EMBED_RID)) used.add(match[1]);
  // 保留非图片关系（样式、主题等）；图片只留仍被引用的。
  const kept: string[] = [];
  const dropTargets = new Set<string>();
  for (const part of rels.split(/(?=<Relationship\b)/)) {
    if (!part.includes("<Relationship")) {
      kept.push(part);
      continue;
    }
    const id = /Id="(rId\d+)"/.exec(part)?.[1];
    const type = /Type="([^"]+)"/.exec(part)?.[1] ?? "";
    const target = /Target="([^"]+)"/.exec(part)?.[1];
    const image = /\/image$/.test(type);
    if (image && id && !used.has(id)) {
      if (target) dropTargets.add(target.replace(/^\.\//, ""));
      continue;
    }
    kept.push(part);
  }
  zip.file("word/_rels/document.xml.rels", kept.join(""), {
    date: relsFile.date,
    createFolders: false,
  });
  for (const target of dropTargets) {
    const path = target.startsWith("word/") ? target : `word/${target}`;
    zip.remove(path);
  }
}
