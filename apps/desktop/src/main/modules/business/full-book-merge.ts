import { mkdir, readFile, writeFile } from "node:fs/promises";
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
  const mergedInner = beforeSect + pageBreak + stripSect(bizBody) + sect;
  const mergedDoc = techDoc.replace(
    /<w:body\b[^>]*>[\s\S]*<\/w:body>/,
    `<w:body>${mergedInner}</w:body>`,
  );
  techZip.file("word/document.xml", mergedDoc);
  return Buffer.from(await techZip.generateAsync({ type: "nodebuffer" }));
}

function extractBodyInner(documentXml: string): string {
  const match = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(documentXml);
  if (!match) throw new Error("合册合并失败：无法解析正文。");
  return match[1];
}

function splitSect(body: string): { beforeSect: string; sect: string } {
  const match = /(<w:sectPr\b[\s\S]*<\/w:sectPr>)\s*$/.exec(body);
  if (!match) return { beforeSect: body, sect: "" };
  return {
    beforeSect: body.slice(0, match.index),
    sect: match[1],
  };
}

function stripSect(body: string): string {
  return body.replace(/<w:sectPr\b[\s\S]*<\/w:sectPr>\s*$/, "");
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

export async function readFilledDraftBuffer(
  folder: string,
  templateVersion: number,
): Promise<Buffer | null> {
  try {
    return await readFile(
      join(folder, "template", `v${templateVersion}`, "filled.docx"),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
