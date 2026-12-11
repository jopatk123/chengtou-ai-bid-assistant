import { expect, test } from "vitest";
import { readImageInfo } from "../../apps/desktop/src/main/modules/writing/asset-image";

/** 只造出识别所需的头部字节，图像数据本身不参与识别。 */
function png(width: number, height: number) {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

function jpeg(width: number, height: number) {
  // 起始标记、一段 16 字节的应用段、一段帧头。
  const bytes = Buffer.alloc(2 + 18 + 11);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  bytes.writeUInt16BE(16, 4);
  bytes[20] = 0xff;
  bytes[21] = 0xc0;
  bytes.writeUInt16BE(9, 22);
  bytes[24] = 8;
  bytes.writeUInt16BE(height, 25);
  bytes.writeUInt16BE(width, 27);
  return bytes;
}

function gif(width: number, height: number) {
  const bytes = Buffer.alloc(10);
  bytes.write("GIF89a", 0, "ascii");
  bytes.writeUInt16LE(width, 6);
  bytes.writeUInt16LE(height, 8);
  return bytes;
}

function bmp(width: number, height: number) {
  const bytes = Buffer.alloc(26);
  bytes.write("BM", 0, "ascii");
  bytes.writeUInt32LE(40, 14);
  bytes.writeInt32LE(width, 18);
  bytes.writeInt32LE(height, 22);
  return bytes;
}

function webp(chunk: "VP8X" | "VP8 " | "VP8L", width: number, height: number) {
  const bytes = Buffer.alloc(30);
  bytes.write("RIFF", 0, "ascii");
  bytes.write("WEBP", 8, "ascii");
  bytes.write(chunk, 12, "ascii");
  if (chunk === "VP8X") {
    bytes.writeUIntLE(width - 1, 24, 3);
    bytes.writeUIntLE(height - 1, 27, 3);
  } else if (chunk === "VP8 ") {
    bytes[23] = 0x9d;
    bytes[24] = 0x01;
    bytes[25] = 0x2a;
    bytes.writeUInt16LE(width, 26);
    bytes.writeUInt16LE(height, 28);
  } else {
    bytes[20] = 0x2f;
    bytes.writeUInt32LE((width - 1) | ((height - 1) << 14), 21);
  }
  return bytes;
}

test("按文件头识别常见图片格式并读出像素宽高", () => {
  expect(readImageInfo(png(640, 480))).toEqual({
    format: "png",
    width: 640,
    height: 480,
  });
  expect(readImageInfo(jpeg(1200, 800))).toEqual({
    format: "jpeg",
    width: 1200,
    height: 800,
  });
  expect(readImageInfo(gif(320, 240))).toEqual({
    format: "gif",
    width: 320,
    height: 240,
  });
  // 自上而下的位图高度为负数，取绝对值。
  expect(readImageInfo(bmp(200, -100))).toEqual({
    format: "bmp",
    width: 200,
    height: 100,
  });
  expect(readImageInfo(webp("VP8X", 1024, 768))).toEqual({
    format: "webp",
    width: 1024,
    height: 768,
  });
  expect(readImageInfo(webp("VP8 ", 800, 600))).toEqual({
    format: "webp",
    width: 800,
    height: 600,
  });
  expect(readImageInfo(webp("VP8L", 300, 200))).toEqual({
    format: "webp",
    width: 300,
    height: 200,
  });
});

test("识别不出的字节不猜格式", () => {
  expect(readImageInfo(Buffer.from("不是图片的文本"))).toBeNull();
  expect(readImageInfo(Buffer.alloc(0))).toBeNull();
  // 截断的头部读不出宽高。
  expect(readImageInfo(png(640, 480).subarray(0, 20))).toBeNull();
  expect(readImageInfo(jpeg(1200, 800).subarray(0, 24))).toBeNull();
  expect(readImageInfo(gif(320, 240).subarray(0, 8))).toBeNull();
  expect(readImageInfo(bmp(200, 100).subarray(0, 20))).toBeNull();
  expect(readImageInfo(webp("VP8 ", 800, 600).subarray(0, 26))).toBeNull();
  // 宽高为零的头部不是有效图片。
  expect(readImageInfo(png(0, 480))).toBeNull();
  expect(readImageInfo(gif(320, 0))).toBeNull();
  // 扩展名相同但内容不是对应格式。
  const renamed = png(10, 10);
  renamed[1] = 0x00;
  expect(readImageInfo(renamed)).toBeNull();
});
