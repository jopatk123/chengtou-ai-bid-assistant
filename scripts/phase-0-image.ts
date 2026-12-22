import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import JSZip from "jszip";
import { buildTechnicalDraftDocx } from "../apps/desktop/src/main/modules/export/draft-docx";

const model = "doubao-seedream-5-0-flash-260915";
const prompt =
  "横版工程技术方案插图：白天的城市支路和连续道路照明灯杆，远景干净，突出巡检对象与灯杆布设，不出现文字、人物或公司标识。";
const relations =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const folder = "test-results/phase-0";
const limit = 12 * 1024 * 1024;
const props = { date: new Date(Date.UTC(2000, 0, 1)), createFolders: false };

function format(bytes: Buffer) {
  if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a")
    return { extension: "png", mime: "image/png" };
  if (bytes.subarray(0, 3).toString("hex") === "ffd8ff")
    return { extension: "jpg", mime: "image/jpeg" };
  throw new Error("待验证的图片必须是 PNG 或 JPEG。");
}

async function capture() {
  const { BID_IMAGE_URL, BID_IMAGE_KEY } = process.env;
  if (!BID_IMAGE_URL || !BID_IMAGE_KEY)
    throw new Error(
      "请注入 BID_IMAGE_URL 和 BID_IMAGE_KEY，或提供已下载样本路径。",
    );
  const endpoint = URL.parse(BID_IMAGE_URL);
  if (
    endpoint?.protocol !== "https:" ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  )
    throw new Error("图片网关须为不含认证信息的 HTTPS 兼容地址。");
  endpoint.pathname =
    endpoint.pathname.replace(/\/+$/u, "") + "/images/generations";
  const start = performance.now();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + BID_IMAGE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      prompt,
      size: "1920x1080",
      n: 1,
      response_format: "url",
      watermark: false,
    }),
    signal: AbortSignal.timeout(90_000),
    redirect: "manual",
  });
  if (!response.ok)
    throw new Error("图像生成请求未成功，HTTP " + response.status);
  const { data } = (await response.json()) as { data?: { url?: string }[] };
  const media = URL.parse(data?.[0]?.url ?? "");
  if (
    media?.protocol !== "https:" ||
    media.username ||
    media.password ||
    !/(?:^|\.)volces\.com$/iu.test(media.hostname)
  )
    throw new Error("图像下载地址不在已验证的火山 TOS 域名内。");
  const download = await fetch(media, {
    signal: AbortSignal.timeout(30_000),
    redirect: "manual",
  });
  if (!download.ok || !download.body) throw new Error("图像下载未成功。");
  const reader = download.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error("图像大于 12 MiB。");
      }
      parts.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = Buffer.concat(parts, total);
  const file = join(folder, "v0-3-image." + format(bytes).extension);
  await writeFile(file, bytes);
  return { file, bytes, elapsedMs: Math.round(performance.now() - start) };
}

function imageSize(file: string) {
  const output = execFileSync(
    "/usr/bin/sips",
    ["-g", "pixelWidth", "-g", "pixelHeight", file],
    { encoding: "utf8" },
  );
  const width = Number(output.match(/pixelWidth:\s*(\d+)/u)?.[1]);
  const height = Number(output.match(/pixelHeight:\s*(\d+)/u)?.[1]);
  if (!width || !height) throw new Error("图像尺寸无法读取。");
  return { width, height };
}

async function embed(file: string, bytes: Buffer) {
  const { extension, mime } = format(bytes);
  const { width, height } = imageSize(file);
  const cx = 5_000_000;
  const cy = Math.round((cx * height) / width);
  const target = "media/v0-3-image." + extension;
  const buffer = await buildTechnicalDraftDocx({
    format: "technical-draft-v1",
    projectName: "阶段 0 自编样本 · 道路照明运维",
    scopeVersion: 1,
    outlineConfirmationId: "synthetic-outline",
    factConfirmationId: "synthetic-fact",
    chapters: [],
  });
  const zip = await JSZip.loadAsync(buffer);
  zip.file("word/" + target, bytes, props);
  const names = {
    document: "word/document.xml",
    rels: "word/_rels/document.xml.rels",
    types: "[Content_Types].xml",
  };
  const [document, rels, types] = await Promise.all(
    Object.values(names).map((path) => zip.file(path)!.async("string")),
  );
  const drawing = [
    "<w:p><w:r><w:drawing>",
    '<wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">',
    `<wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="道路照明巡检插图" descr="市政道路照明灯杆分布"/>`,
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">',
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">',
    '<pic:nvPicPr><pic:cNvPr id="0" name="道路照明巡检"/><pic:cNvPicPr/></pic:nvPicPr>',
    `<pic:blipFill><a:blip xmlns:r="${relations}" r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`,
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`,
    "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>",
  ].join("");
  zip.file(
    names.document,
    document.replace("<w:sectPr>", drawing + "<w:sectPr>"),
    props,
  );
  zip.file(
    names.rels,
    rels.replace(
      "</Relationships>",
      `<Relationship Id="rId2" Type="${relations}/image" Target="${target}"/></Relationships>`,
    ),
    props,
  );
  zip.file(
    names.types,
    types.replace(
      "</Types>",
      `<Default Extension="${extension}" ContentType="${mime}"/></Types>`,
    ),
    props,
  );

  const path = join(folder, "v0-3-image.docx");
  await writeFile(
    path,
    await zip.generateAsync({ type: "nodebuffer", compression: "STORE" }),
  );
  return { path, width, height, mime };
}

await mkdir(folder, { recursive: true });
const input = process.env.BID_IMAGE_INPUT;
const sample = input
  ? { file: input, bytes: await readFile(input), elapsedMs: undefined }
  : await capture();
const result = await embed(sample.file, sample.bytes);
process.stdout.write(
  JSON.stringify(
    {
      model,
      elapsedMs: sample.elapsedMs,
      imageBytes: sample.bytes.length,
      ...result,
    },
    null,
    2,
  ) + "\n",
);
