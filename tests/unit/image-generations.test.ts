import { expect, test, vi } from "vitest";
import {
  generateImage,
  type ImageModel,
} from "../../apps/desktop/src/main/infra/ai/image-generations";

const model: ImageModel = {
  baseUrl: "https://model.invalid/v1/",
  apiKey: "test-key",
  model: "test-image-model",
  timeoutMs: 1_000,
};
const prompt = "城市支路的道路照明灯杆";
const size = "1920x1080";

/** 只含识别所需签名和 IHDR 的 PNG。 */
function png(width: number, height: number) {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

function reply(url: string, usage?: Record<string, number>) {
  return Response.json({ data: [{ url }], ...(usage && { usage }) });
}

test("按配置的尺寸请求一张图，取回原图并读出格式、尺寸和用量", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      reply("https://cdn.invalid/image.jpg", {
        prompt_tokens: 7,
        completion_tokens: 0,
      }),
    )
    .mockResolvedValueOnce(new Response(png(1920, 1080)));

  await expect(
    generateImage(model, prompt, size, undefined, request),
  ).resolves.toMatchObject({
    ok: true,
    image: { format: "png", width: 1920, height: 1080 },
    usage: { inputTokens: 7, outputTokens: 0 },
    elapsedMs: expect.any(Number),
  });
  const [url, init] = request.mock.calls[0];
  expect(String(url)).toBe("https://model.invalid/v1/images/generations");
  expect(init?.method).toBe("POST");
  expect(init?.headers).toMatchObject({ Authorization: "Bearer test-key" });
  expect(init?.redirect).toBe("manual");
  expect(JSON.parse(String(init?.body))).toEqual({
    model: "test-image-model",
    prompt,
    size,
    n: 1,
    response_format: "url",
    watermark: false,
  });
  // 下载只带签名地址，不把网关密钥交给图片站点。
  const [media, download] = request.mock.calls[1];
  expect(String(media)).toBe("https://cdn.invalid/image.jpg");
  expect(download?.headers).toBeUndefined();
  expect(download?.redirect).toBe("manual");
});

test.each([
  ["https://model.invalid", "https://model.invalid/v1/images/generations"],
  ["https://model.invalid/", "https://model.invalid/v1/images/generations"],
  [
    "https://model.invalid/api/v1",
    "https://model.invalid/api/v1/images/generations",
  ],
])("只填根地址时按 OpenAI 兼容约定补 /v1（%s）", async (baseUrl, expected) => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply("https://cdn.invalid/image.jpg"))
    .mockResolvedValueOnce(new Response(png(1920, 1080)));
  await expect(
    generateImage({ ...model, baseUrl }, prompt, size, undefined, request),
  ).resolves.toMatchObject({ ok: true });
  const [url] = request.mock.calls[0];
  expect(String(url)).toBe(expected);
});

test.each([
  "http://model.invalid/v1",
  "https://user@model.invalid/v1",
  "https://model.invalid/v1?key=invalid",
  "https://model.invalid/v1#fragment",
])("地址不可用时请求不发出（%s）", async (baseUrl) => {
  const request = vi.fn<typeof fetch>();
  await expect(
    generateImage({ ...model, baseUrl }, prompt, size, undefined, request),
  ).resolves.toMatchObject({
    ok: false,
    phase: "request",
    reason: "invalid_configuration",
  });
  expect(request).not.toHaveBeenCalled();
});

test.each(["1920X1080", "1920x", "0x1080", "1920x1080x1", "wide"])(
  "尺寸写法无效时不发请求（%s）",
  async (invalid) => {
    const request = vi.fn<typeof fetch>();
    await expect(
      generateImage(model, prompt, invalid, undefined, request),
    ).resolves.toMatchObject({ ok: false, reason: "invalid_configuration" });
    expect(request).not.toHaveBeenCalled();
  },
);

test("上游拒绝请求时只给状态码，不带回响应原文", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response("private echo of prompt or key", { status: 429 }),
    );
  await expect(
    generateImage(model, prompt, size, undefined, request),
  ).resolves.toMatchObject({
    ok: false,
    phase: "request",
    reason: "http",
    httpStatus: 429,
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test.each([
  { response: () => new Response("not JSON"), reason: "invalid_response" },
  { response: () => Response.json({ data: [] }), reason: "invalid_response" },
  {
    response: () => Response.json({ data: [{ b64_json: "..." }] }),
    reason: "invalid_response",
  },
  {
    response: () => new Response("中".repeat(350_000)),
    reason: "response_limit",
  },
])("元数据响应不可用时记为 $reason", async ({ response, reason }) => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(response());
  await expect(
    generateImage(model, prompt, size, undefined, request),
  ).resolves.toMatchObject({ ok: false, phase: "request", reason });
  expect(request).toHaveBeenCalledTimes(1);
});

test.each([
  "http://cdn.invalid/image.png",
  "https://user:pass@cdn.invalid/image.png",
  "https://127.0.0.1/image.png",
  "https://198.18.0.77/image.png",
  "https://10.1.2.3/image.png",
  "https://169.254.169.254/latest/meta-data",
  "https://192.168.0.1/image.png",
  "https://[::1]/image.png",
  "https://[fe80::1]/image.png",
  "https://[fd00::1]/image.png",
  "https://localhost/image.png",
  "https://localhost./image.png",
  "https://[ff02::1]/image.png",
  "blob:https://model.invalid/image.png",
  "https://printer.local/image.png",
  "https://service.internal/image.png",
])("图片地址不在允许范围内时不下载（%s）", async (url) => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(reply(url));
  await expect(
    generateImage(model, prompt, size, undefined, request),
  ).resolves.toMatchObject({
    ok: false,
    phase: "download",
    reason: "blocked_url",
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test("本机回环服务给出的同源地址可以下载", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply("http://127.0.0.1:7860/file=image.png"))
    .mockResolvedValueOnce(new Response(png(64, 64)));
  await expect(
    generateImage(
      { ...model, baseUrl: "http://127.0.0.1:7860/v1" },
      prompt,
      size,
      undefined,
      request,
    ),
  ).resolves.toMatchObject({ ok: true, image: { width: 64, height: 64 } });
  expect(request).toHaveBeenCalledTimes(2);
});

test.each([
  {
    response: () => new Response("missing", { status: 404 }),
    failure: { reason: "http", httpStatus: 404 },
  },
  {
    response: () => new Response("不是图片的文本"),
    failure: { reason: "unsupported_image" },
  },
  {
    response: () => new Response(new Uint8Array(21 * 1024 * 1024)),
    failure: { reason: "response_limit" },
  },
])("取回的图片不可用时记为 $failure.reason", async ({ response, failure }) => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply("https://cdn.invalid/image.png"))
    .mockResolvedValueOnce(response());
  await expect(
    generateImage(model, prompt, size, undefined, request),
  ).resolves.toMatchObject({ ok: false, ...failure });
});

test("区分用户取消与请求超时，并记下所处阶段", async () => {
  const request = vi.fn<typeof fetch>((_, init) => {
    return new Promise((_, reject) => {
      init?.signal?.addEventListener(
        "abort",
        () => reject(init.signal?.reason),
        { once: true },
      );
    });
  });
  const controller = new AbortController();
  const pending = generateImage(
    model,
    prompt,
    size,
    controller.signal,
    request,
  );
  controller.abort();
  await expect(pending).resolves.toMatchObject({
    ok: false,
    phase: "request",
    reason: "cancelled",
  });

  await expect(
    generateImage(
      { ...model, timeoutMs: 10 },
      prompt,
      size,
      undefined,
      request,
    ),
  ).resolves.toMatchObject({
    ok: false,
    phase: "request",
    reason: "timeout",
  });

  const stalled = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply("https://cdn.invalid/image.png"))
    .mockImplementationOnce((_, init) => {
      return new Promise((_, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason),
          { once: true },
        );
      });
    });
  await expect(
    generateImage(
      { ...model, timeoutMs: 10 },
      prompt,
      size,
      undefined,
      stalled,
    ),
  ).resolves.toMatchObject({
    ok: false,
    phase: "download",
    reason: "timeout",
  });
});

test("网络错误按所处阶段记为 network", async () => {
  const request = vi.fn<typeof fetch>().mockRejectedValue(new Error("reset"));
  await expect(
    generateImage(model, prompt, size, undefined, request),
  ).resolves.toMatchObject({
    ok: false,
    phase: "request",
    reason: "network",
  });
});
