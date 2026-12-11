import type { ImageFormat } from "@chengtou/contracts";

/**
 * 只按文件头识别图片格式并读出像素宽高，不解码图像数据。
 * 识别不出的字节不猜格式，由调用方按原字节保留。
 */
export type ImageInfo = { format: ImageFormat; width: number; height: number };

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length));
const be16 = (bytes: Uint8Array, at: number) =>
  (bytes[at] << 8) | bytes[at + 1];
const le16 = (bytes: Uint8Array, at: number) =>
  bytes[at] | (bytes[at + 1] << 8);
const be32 = (bytes: Uint8Array, at: number) =>
  ((bytes[at] << 24) |
    (bytes[at + 1] << 16) |
    (bytes[at + 2] << 8) |
    bytes[at + 3]) >>>
  0;
const le32 = (bytes: Uint8Array, at: number) =>
  (bytes[at] |
    (bytes[at + 1] << 8) |
    (bytes[at + 2] << 16) |
    (bytes[at + 3] << 24)) >>>
  0;

function sized(
  format: ImageFormat,
  width: number,
  height: number,
): ImageInfo | null {
  return width > 0 && height > 0 ? { format, width, height } : null;
}

function png(bytes: Uint8Array): ImageInfo | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (
    bytes.length < 24 ||
    !signature.every((value, index) => bytes[index] === value) ||
    ascii(bytes, 12, 4) !== "IHDR"
  )
    return null;
  return sized("png", be32(bytes, 16), be32(bytes, 20));
}

function jpeg(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    // 无参数段的标记：起始、无操作和重启动。
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      offset += 2;
      continue;
    }
    if (marker === 0xd9) return null;
    const length = be16(bytes, offset + 2);
    if (length < 2) return null;
    const isFrame =
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc;
    if (isFrame) {
      if (offset + 9 > bytes.length) return null;
      return sized("jpeg", be16(bytes, offset + 7), be16(bytes, offset + 5));
    }
    offset += 2 + length;
  }
  return null;
}

function gif(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length < 10) return null;
  const signature = ascii(bytes, 0, 6);
  if (signature !== "GIF87a" && signature !== "GIF89a") return null;
  return sized("gif", le16(bytes, 6), le16(bytes, 8));
}

function bmp(bytes: Uint8Array): ImageInfo | null {
  if (bytes.length < 26 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null;
  // 只认带 BITMAPINFOHEADER 的位图；更早的 OS/2 头没有可用的宽高。
  if (le32(bytes, 14) < 40) return null;
  const width = le32(bytes, 18) | 0;
  const height = le32(bytes, 22) | 0;
  return sized("bmp", Math.abs(width), Math.abs(height));
}

function webp(bytes: Uint8Array): ImageInfo | null {
  if (
    bytes.length < 30 ||
    ascii(bytes, 0, 4) !== "RIFF" ||
    ascii(bytes, 8, 4) !== "WEBP"
  )
    return null;
  const chunk = ascii(bytes, 12, 4);
  if (chunk === "VP8X") {
    return sized(
      "webp",
      1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
      1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
    );
  }
  if (chunk === "VP8 ") {
    // 有损帧以 9D 01 2A 起始，其后各 14 位是宽高。
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a)
      return null;
    return sized("webp", le16(bytes, 26) & 0x3fff, le16(bytes, 28) & 0x3fff);
  }
  if (chunk === "VP8L") {
    if (bytes[20] !== 0x2f) return null;
    const bits = le32(bytes, 21);
    return sized("webp", (bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
  }
  return null;
}

export function readImageInfo(bytes: Uint8Array): ImageInfo | null {
  return (
    png(bytes) ?? jpeg(bytes) ?? gif(bytes) ?? bmp(bytes) ?? webp(bytes) ?? null
  );
}
