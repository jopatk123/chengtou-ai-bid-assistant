import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import JSZip from "jszip";
import { wordNamespaces } from "../../draft-word-ml";

/**
 * 把商务底稿的正文块接到技术草稿末尾（合册最小合并）。
 * 商务侧图片关系会重映射并拷入技术包；页眉页脚仍不并入。
 * 失败时写出现场目录供诊断。
 */
export async function mergeTechnicalAndBusinessDocx(
  technical: Buffer,
  business: Buffer,
): Promise<Buffer> {
  const techZip = await JSZip.loadAsync(technical);
  const bizZip = await JSZip.loadAsync(business);
  const techDocFile = techZip.file("word/document.xml");
  const bizDocFile = bizZip.file("word/document.xml");
  if (!techDocFile || !bizDocFile)
    throw new Error("合册合并失败：缺少 word/document.xml。");
  const techDoc = await techDocFile.async("string");
  const bizDoc = await bizDocFile.async("string");

  const techBody = extractBodyInner(techDoc);
  const bizBody = extractBodyInner(bizDoc);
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

async function remapBusinessImages(
  techZip: JSZip,
  bizZip: JSZip,
  businessBlocks: string,
  techDoc: string,
): Promise<{ body: string }> {
  const embeds = [...businessBlocks.matchAll(/r:embed="(rId[^"]+)"/g)].map(
    (match) => match[1],
  );
  if (!embeds.length) return { body: businessBlocks };

  const bizRelsFile = bizZip.file("word/_rels/document.xml.rels");
  const techRelsFile = techZip.file("word/_rels/document.xml.rels");
  const typesFile = techZip.file("[Content_Types].xml");
  if (!bizRelsFile || !techRelsFile || !typesFile)
    throw new Error("合册合并失败：缺少关系或内容类型部件。");
  const bizRels = await bizRelsFile.async("string");
  let techRels = await techRelsFile.async("string");
  let types = await typesFile.async("string");

  let nextId =
    Math.max(
      0,
      ...[...techRels.matchAll(/Id="rId(\d+)"/g)].map((match) =>
        Number(match[1]),
      ),
      ...[...techDoc.matchAll(/r:embed="rId(\d+)"/g)].map((match) =>
        Number(match[1]),
      ),
    ) + 1;

  let body = businessBlocks;
  const used = new Set<string>();
  for (const oldId of embeds) {
    if (used.has(oldId)) continue;
    used.add(oldId);
    const rel = new RegExp(
      `<Relationship[^>]*Id="${oldId}"[^>]*\\/?>`,
      "i",
    ).exec(bizRels);
    if (!rel) throw new Error(`合册合并失败：商务底稿缺少图片关系 ${oldId}。`);
    const target = /Target="([^"]+)"/.exec(rel[0])?.[1];
    if (!target) throw new Error(`合册合并失败：图片关系 ${oldId} 无目标。`);
    const sourcePath = target.startsWith("/")
      ? target.slice(1)
      : target.startsWith("word/")
        ? target
        : `word/${target.replace(/^\.\//, "")}`;
    const media = bizZip.file(sourcePath);
    if (!media) throw new Error(`合册合并失败：找不到商务图片 ${sourcePath}。`);
    const bytes = await media.async("nodebuffer");
    const extension = sourcePath.split(".").pop()?.toLowerCase() || "bin";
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
    body = body.split(`r:embed="${oldId}"`).join(`r:embed="${newId}"`);
  }

  techZip.file("word/_rels/document.xml.rels", techRels, {
    date: techRelsFile.date,
    createFolders: false,
  });
  techZip.file("[Content_Types].xml", types, {
    date: typesFile.date,
    createFolders: false,
  });
  return { body };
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
