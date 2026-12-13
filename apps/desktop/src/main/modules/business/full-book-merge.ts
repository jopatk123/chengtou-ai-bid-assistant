import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import JSZip from "jszip";

/**
 * 把商务底稿的正文块接到技术草稿末尾（合册最小合并）。
 * 不做样式归一；商务侧媒体/页眉页脚暂不并入（附件嵌图本阶段不做）。
 * 失败时写出现场目录供诊断。
 */
export async function mergeTechnicalAndBusinessDocx(
  technical: Buffer,
  business: Buffer,
): Promise<Buffer> {
  const techZip = await JSZip.loadAsync(technical);
  const bizZip = await JSZip.loadAsync(business);
  const techDoc = await techZip.file("word/document.xml")?.async("string");
  const bizDoc = await bizZip.file("word/document.xml")?.async("string");
  if (!techDoc || !bizDoc)
    throw new Error("合册合并失败：缺少 word/document.xml。");

  const techBody = extractBodyInner(techDoc);
  const bizBody = extractBodyInner(bizDoc);
  // 技术稿保留自己的 sectPr；商务正文块插在 sectPr 之前，中间加分页。
  const pageBreak =
    '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t xml:space="preserve">（以下为商务底稿）</w:t></w:r></w:p>';
  const { beforeSect, sect } = splitSect(techBody);
  const businessBlocks = splitSect(bizBody).beforeSect;
  // 商务文档的关系编号只在原包内有效，直接复制可能把图片指向技术稿里的另一张图。
  if (/\br:(?:id|embed|link)\s*=/.test(businessBlocks))
    throw new Error(
      "商务正文含图片、链接或分节页眉等外部关系，暂不支持合册，请先单独核对底稿。",
    );
  const mergedInner = beforeSect + pageBreak + businessBlocks + sect;
  const mergedDoc = techDoc.replace(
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
  techZip.file(
    "word/document.xml",
    mergedDoc.replace(root, (tag) => tag.slice(0, -1) + namespaces + ">"),
    {
      date: techZip.file("word/document.xml")!.date,
      createFolders: false,
    },
  );
  return Buffer.from(await techZip.generateAsync({ type: "nodebuffer" }));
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
