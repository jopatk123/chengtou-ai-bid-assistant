import { attachPageBreaks } from "./business-page-breaks";
import { referenceTechnicalResponse } from "./full-book-response";
import {
  lastDrawingId,
  imageRelationships,
  openRelationships,
} from "./word-images";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import JSZip from "jszip";
import type { TenderKind } from "@chengtou/contracts";
import { wordNamespaces } from "../export/draft-word-ml";
import { CONSTRUCTION_TECHNICAL_PLACEHOLDER } from "../template/construction-format-docx";

/**
 * 把商务底稿的正文块接到技术草稿末尾（合册最小合并）。
 * 商务侧图片关系会重映射并拷入技术包；页眉页脚仍不并入。
 * 失败时写出现场目录供诊断。
 */
export async function mergeTechnicalAndBusinessDocx(
  technical: Buffer,
  business: Buffer,
  requireReference = false,
  includeStyles = false,
  kind: TenderKind = "service",
): Promise<Buffer> {
  if (kind === "construction")
    return mergeConstructionBook(technical, business, includeStyles);
  const techZip = await JSZip.loadAsync(technical);
  const bizZip = await JSZip.loadAsync(business);
  const techDocFile = techZip.file("word/document.xml");
  const bizDocFile = bizZip.file("word/document.xml");
  if (!techDocFile || !bizDocFile)
    throw new Error("合册合并失败：缺少 word/document.xml。");
  const techDoc = await techDocFile.async("string");
  const bizDoc = await bizDocFile.async("string");

  const techBody = extractBodyInner(techDoc);
  const referenced = referenceTechnicalResponse(techDoc, bizDoc);
  if (requireReference && referenced === bizDoc)
    throw new Error("技术响应表未能与商务样表对应，请核对后再定稿。");
  const bizBody = extractBodyInner(referenced);
  // 技术稿保留自己的 sectPr；商务正文块插在 sectPr 之前，中间加分页。
  const pageBreak =
    '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t xml:space="preserve">（以下为商务底稿）</w:t></w:r></w:p>';
  const { beforeSect, sect } = splitSect(techBody);
  let businessBlocks = splitSect(bizBody).beforeSect;

  // 商务文档的关系编号只在原包内有效，需重映射后再拷媒体。
  if (/\br:(?:id|link)\s*=/.test(businessBlocks))
    throw new Error(
      "商务正文含超链接或分节页眉等外部关系，暂不支持合册，请先单独核对底稿。",
    );
  const remapped = await remapBusinessImages(
    techZip,
    bizZip,
    businessBlocks,
    techDoc,
  );
  businessBlocks = remapped.body;
  if (includeStyles)
    businessBlocks = await mergeBusinessStyles(
      techZip,
      bizZip,
      attachPageBreaks(businessBlocks),
    );

  const mergedInner = beforeSect + pageBreak + businessBlocks + sect;
  let mergedDoc = techDoc.replace(
    /<w:body\b[^>]*>[\s\S]*<\/w:body>/,
    () => `<w:body>${mergedInner}</w:body>`,
  );
  // Word 常在文档根声明 w14 等正文使用的扩展前缀。
  const root = /<w:document\b[^>]*>/;
  const techRoot = root.exec(techDoc)?.[0] ?? "";
  const bizRoot = root.exec(bizDoc)?.[0] ?? "";
  const namespaces = [
    ...bizRoot.matchAll(/\sxmlns:([\w.-]+)=(?:"[^"]*"|'[^']*')/g),
  ]
    .filter(([, prefix]) => !techRoot.includes(`xmlns:${prefix}=`))
    .map(([declaration]) => declaration)
    .join("");
  const drawingNs: Array<[string, string]> = [
    ["xmlns:r", wordNamespaces.r],
    ["xmlns:wp", wordNamespaces.wp],
    ["xmlns:a", wordNamespaces.a],
    ["xmlns:pic", wordNamespaces.pic],
  ];
  mergedDoc = mergedDoc.replace(root, (tag) => {
    let next = tag.slice(0, -1) + namespaces;
    for (const [attr, uri] of drawingNs) {
      if (!next.includes(`${attr}=`) && !techRoot.includes(`${attr}=`))
        next += ` ${attr}="${uri}"`;
    }
    return next + ">";
  });
  techZip.file("word/document.xml", mergedDoc, {
    date: techDocFile.date,
    createFolders: false,
  });
  return Buffer.from(await techZip.generateAsync({ type: "nodebuffer" }));
}

/** 施工合册以第八章为骨架，把技术正文写入「施工组织设计」。 */
async function mergeConstructionBook(
  technical: Buffer,
  business: Buffer,
  includeStyles: boolean,
): Promise<Buffer> {
  const techZip = await JSZip.loadAsync(technical);
  const bizZip = await JSZip.loadAsync(business);
  const techDocFile = techZip.file("word/document.xml");
  const bizDocFile = bizZip.file("word/document.xml");
  if (!techDocFile || !bizDocFile)
    throw new Error("合册合并失败：缺少 word/document.xml。");
  const techDoc = await techDocFile.async("string");
  const bizDoc = await bizDocFile.async("string");
  const technicalChapters = technicalChapterBlocks(
    splitSect(extractBodyInner(techDoc)).beforeSect,
  );
  const { beforeSect, sect } = splitSect(extractBodyInner(bizDoc));
  if (/\br:(?:id|link)\s*=/.test(beforeSect))
    throw new Error(
      "商务正文含超链接或分节页眉等外部关系，暂不支持合册，请先单独核对底稿。",
    );
  const remapped = await remapBusinessImages(
    bizZip,
    techZip,
    technicalChapters,
    bizDoc,
  );
  const technicalBody = promoteConstructionOrgHeadings(
    includeStyles
      ? await mergeBusinessStyles(bizZip, techZip, remapped.body)
      : remapped.body,
  );
  const injected = injectTechnicalIntoConstruction(beforeSect, technicalBody);
  let mergedDoc = bizDoc.replace(
    /<w:body\b[^>]*>[\s\S]*<\/w:body>/,
    () => `<w:body>${injected}${sect}</w:body>`,
  );
  const root = /<w:document\b[^>]*>/;
  const techRoot = root.exec(techDoc)?.[0] ?? "";
  const bizRoot = root.exec(bizDoc)?.[0] ?? "";
  const namespaces = [
    ...techRoot.matchAll(/\sxmlns:([\w.-]+)=(?:"[^"]*"|'[^']*')/g),
  ]
    .filter(([, prefix]) => !bizRoot.includes(`xmlns:${prefix}=`))
    .map(([declaration]) => declaration)
    .join("");
  const drawingNs: Array<[string, string]> = [
    ["xmlns:r", wordNamespaces.r],
    ["xmlns:wp", wordNamespaces.wp],
    ["xmlns:a", wordNamespaces.a],
    ["xmlns:pic", wordNamespaces.pic],
  ];
  mergedDoc = mergedDoc.replace(root, (tag) => {
    let next = tag.slice(0, -1) + namespaces;
    for (const [attr, uri] of drawingNs) {
      if (!next.includes(`${attr}=`) && !bizRoot.includes(`${attr}=`))
        next += ` ${attr}="${uri}"`;
    }
    return next + ">";
  });
  bizZip.file("word/document.xml", mergedDoc, {
    date: bizDocFile.date,
    createFolders: false,
  });
  return Buffer.from(await bizZip.generateAsync({ type: "nodebuffer" }));
}

const CONSTRUCTION_CREDENTIAL_HEADING =
  /近年完成|投标人基本情况|拟派项目管理机构|中小企业声明/;

function paragraphPlainText(xml: string) {
  return [...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)]
    .map((match) => match[1])
    .join("");
}

function technicalChapterBlocks(beforeSect: string): string {
  const starts: number[] = [];
  let cursor = 0;
  while (cursor < beforeSect.length) {
    const start = beforeSect.indexOf("<w:p", cursor);
    if (start < 0) break;
    const end = beforeSect.indexOf("</w:p>", start);
    if (end < 0) break;
    const closeAt = end + "</w:p>".length;
    if (beforeSect.slice(start, closeAt).includes('w:val="Heading1"'))
      starts.push(start);
    cursor = closeAt;
  }
  const body =
    starts.length === 0
      ? beforeSect
      : starts
          .map((from, index) =>
            beforeSect.slice(
              from,
              index + 1 < starts.length ? starts[index + 1] : beforeSect.length,
            ),
          )
          .filter((section) => {
            const text = paragraphPlainText(section);
            return !CONSTRUCTION_CREDENTIAL_HEADING.test(text.slice(0, 40));
          })
          .join("");
  return body
    .replace(/\bw:val="Heading1"/g, 'w:val="Heading2"')
    .replace(
      /<w:p\b[\s\S]*?<\/w:p>(?:\s*<w:tbl\b[\s\S]*?<\/w:tbl>)?/g,
      (chunk) => {
        const paraEnd = chunk.indexOf("</w:p>") + "</w:p>".length;
        const paragraph = chunk.slice(0, paraEnd);
        const text = paragraphPlainText(paragraph).replace(/\s/g, "");
        if (/^(?:偏离表|评分索引表)$/.test(text)) return "";
        if (/^【待(?:填写|复核)】/.test(text) && text.length < 40)
          return chunk.slice(paraEnd);
        return chunk;
      },
    );
}

function promoteConstructionOrgHeadings(body: string) {
  return body.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (paragraph) => {
    const text = paragraphPlainText(paragraph).replace(/\s/g, "");
    if (
      !/^[一二三四五六七八九十]+、.{1,40}$/.test(text) ||
      /w:val="Heading[123]"/.test(paragraph)
    )
      return paragraph;
    if (/w:pStyle w:val="[^"]+"/.test(paragraph))
      return paragraph.replace(
        /w:pStyle w:val="[^"]+"/,
        'w:pStyle w:val="Heading3"',
      );
    if (paragraph.includes("</w:pPr>"))
      return paragraph.replace(
        "</w:pPr>",
        '<w:pStyle w:val="Heading3"/></w:pPr>',
      );
    return paragraph.replace(
      "<w:p>",
      '<w:p><w:pPr><w:pStyle w:val="Heading3"/></w:pPr>',
    );
  });
}

function injectTechnicalIntoConstruction(
  businessBlocks: string,
  technicalBlocks: string,
): string {
  let cursor = 0;
  while (cursor < businessBlocks.length) {
    const start = businessBlocks.indexOf("<w:p", cursor);
    if (start < 0) break;
    const end = businessBlocks.indexOf("</w:p>", start);
    if (end < 0) break;
    const closeAt = end + "</w:p>".length;
    if (
      businessBlocks
        .slice(start, closeAt)
        .includes(CONSTRUCTION_TECHNICAL_PLACEHOLDER)
    )
      return (
        businessBlocks.slice(0, start) +
        technicalBlocks +
        businessBlocks.slice(closeAt)
      );
    cursor = closeAt;
  }
  cursor = 0;
  while (cursor < businessBlocks.length) {
    const start = businessBlocks.indexOf("<w:p", cursor);
    if (start < 0) break;
    const end = businessBlocks.indexOf("</w:p>", start);
    if (end < 0) break;
    const closeAt = end + "</w:p>".length;
    if (businessBlocks.slice(start, closeAt).includes("九、施工组织设计"))
      return (
        businessBlocks.slice(0, closeAt) +
        technicalBlocks +
        businessBlocks.slice(closeAt)
      );
    cursor = closeAt;
  }
  return businessBlocks + technicalBlocks;
}

const IMAGE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "wmf",
  "emf",
  "tif",
  "tiff",
]);

function safeImageExtension(sourcePath: string) {
  const base = sourcePath.split(/[/\\]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  const raw = (dot >= 0 ? base.slice(dot + 1) : "").toLowerCase();
  return IMAGE_EXTENSIONS.has(raw) ? raw : "bin";
}

async function remapBusinessImages(
  techZip: JSZip,
  bizZip: JSZip,
  businessBlocks: string,
  techDoc: string,
): Promise<{ body: string }> {
  const embed = /\br:embed\s*=\s*["']([^"']+)["']/g;
  const embeds = new Set(
    [...businessBlocks.matchAll(embed)].map((match) => match[1]),
  );
  let drawingId = lastDrawingId(techDoc);
  const body = businessBlocks.replace(
    /(<wp:docPr\b[^>]*?\sid\s*=\s*["'])\d+(["'])/g,
    (_, start: string, end: string) => start + ++drawingId + end,
  );
  if (!embeds.size) return { body };

  const bizRelsFile = bizZip.file("word/_rels/document.xml.rels");
  const techRelsFile = techZip.file("word/_rels/document.xml.rels");
  const typesFile = techZip.file("[Content_Types].xml");
  if (!bizRelsFile || !techRelsFile || !typesFile)
    throw new Error("合册合并失败：缺少关系或内容类型部件。");
  const bizRels = imageRelationships(await bizRelsFile.async("string"));
  let techRels = openRelationships(await techRelsFile.async("string"));
  let types = await typesFile.async("string");
  const taken = imageRelationships(techRels);
  let nextId = 1;
  const mapped = new Map<string, string>();
  for (const oldId of embeds) {
    const rel = bizRels.get(oldId);
    if (
      !rel ||
      !/\/image["']/.test(rel) ||
      /TargetMode\s*=\s*["']External/.test(rel)
    )
      throw new Error(`合册合并失败：商务底稿缺少图片关系 ${oldId}。`);
    const target = /\bTarget\s*=\s*["']([^"']+)["']/.exec(rel)?.[1];
    if (!target) throw new Error(`合册合并失败：图片关系 ${oldId} 无目标。`);
    const sourcePath = target.startsWith("/")
      ? target.slice(1)
      : target.startsWith("word/")
        ? target
        : `word/${target.replace(/^\.\//, "")}`;
    const media = bizZip.file(sourcePath);
    if (!media) throw new Error(`合册合并失败：找不到商务图片 ${sourcePath}。`);
    const bytes = await media.async("nodebuffer");
    const extension = safeImageExtension(sourcePath);
    while (
      taken.has(`rId${nextId}`) ||
      techZip.file(`word/media/fullbook-rId${nextId}.${extension}`)
    )
      nextId++;
    const newId = `rId${nextId++}`;
    const newPart = `media/fullbook-${newId}.${extension}`;
    techZip.file(`word/${newPart}`, bytes, {
      date: techRelsFile.date,
      createFolders: false,
    });
    techRels = techRels.replace(
      "</Relationships>",
      `<Relationship Id="${newId}" Type="${wordNamespaces.r}/image" Target="${newPart}"/></Relationships>`,
    );
    const contentType =
      extension === "png"
        ? "image/png"
        : extension === "jpg" || extension === "jpeg"
          ? "image/jpeg"
          : extension === "gif"
            ? "image/gif"
            : extension === "bmp"
              ? "image/bmp"
              : null;
    if (
      contentType &&
      !types.includes(`Extension="${extension}"`) &&
      !types.includes(`Extension="${extension.toUpperCase()}"`)
    )
      types = types.replace(
        "</Types>",
        `<Default Extension="${extension}" ContentType="${contentType}"/></Types>`,
      );
    mapped.set(oldId, newId);
  }

  techZip.file("word/_rels/document.xml.rels", techRels, {
    date: techRelsFile.date,
    createFolders: false,
  });
  techZip.file("[Content_Types].xml", types, {
    date: typesFile.date,
    createFolders: false,
  });
  // 一次替换，避免新编号恰好是后续图片的旧编号。
  return {
    body: body.replace(embed, (_, id: string) => `r:embed="${mapped.get(id)}"`),
  };
}

function extractBodyInner(documentXml: string): string {
  const match = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(documentXml);
  if (!match) throw new Error("合册合并失败：无法解析正文。");
  return match[1];
}

function splitSect(body: string): { beforeSect: string; sect: string } {
  // 正文中间也可能有段落级分节，只有最后一个直接子节点属于文档尾部。
  const index = body.lastIndexOf("<w:sectPr");
  if (
    index < 0 ||
    !/^<w:sectPr\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:sectPr>)\s*$/.test(
      body.slice(index),
    )
  )
    return { beforeSect: body, sect: "" };
  return { beforeSect: body.slice(0, index), sect: body.slice(index) };
}

/** 保存合册失败现场，便于按范围重试。 */
export async function saveFullBookFailureScene(
  folder: string,
  detail: {
    stage: string;
    message: string;
    technicalBytes?: number;
    businessPath?: string;
  },
): Promise<string> {
  const dir = join(
    folder,
    "exports",
    "failures",
    `full-book-${Date.now().toString(36)}`,
  );
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "failure.json"),
    JSON.stringify({ ...detail, at: new Date().toISOString() }, null, 2),
    "utf8",
  );
  return dir;
}

// 只拷正文会留下悬空段落样式，部分阅读器因此把表格展成单列文本。
async function mergeBusinessStyles(tech: JSZip, biz: JSZip, body: string) {
  const path = "word/styles.xml";
  const target = tech.file(path);
  const source = await biz.file(path)?.async("string");
  if (!target || !source) return body;
  const current = await target.async("string");
  const styles = source.match(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/gu) ?? [];
  const ids = new Map<string, string>();
  for (const style of styles) {
    const id = style.match(/w:styleId="([^"]+)"/u)?.[1];
    if (id) ids.set(id, "Business_" + id);
  }
  const remap = (s: string) =>
    s.replace(
      /(<w:(?:pStyle|rStyle|tblStyle|basedOn|link|next)\b[^>]*?w:val="|<w:style\b[^>]*?w:styleId=")([^"]+)"/gu,
      (_, prefix: string, id: string) => prefix + (ids.get(id) ?? id) + '"',
    );
  const ns =
    source
      .match(/<w:styles\b[^>]*>/u)?.[0]
      .match(/xmlns:[\w.-]+="[^"]+"/gu)
      ?.filter((x) => !current.includes(x.split("=")[0] + "="))
      .join(" ") ?? "";
  const imported = styles
    .map((s) =>
      remap(
        s
          .replace(/ w:default="[^"]*"/u, "")
          .replace(/<w:name w:val="/u, '<w:name w:val="商务_'),
      ),
    )
    .join("");
  const xml = current
    .replace(/<w:styles\b/u, () => "<w:styles " + ns)
    .replace("</w:styles>", () => imported + "</w:styles>");
  tech.file(path, xml, { date: target.date, createFolders: false });
  return remap(body);
}
