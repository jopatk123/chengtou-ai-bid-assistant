import {
  MAX_ASSET_BYTES,
  type ImageGenerationFailure,
  type ImageGenerationPhase,
  type ImageModelFailure,
} from "@chengtou/contracts";
import {
  downloadAllowed,
  downloadPublicImage,
  BlockedImageAddress,
} from "./image-download";
import { readImageInfo, type ImageInfo } from "../files/image-info";

export type ImageModel = {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
};

type Usage = { inputTokens: number; outputTokens: number };

/** 成功时给出可识别的图片字节；失败时只给阶段和原因，不带响应原文、请求内容和密钥。 */
export type ImageGeneration =
  | { ok: true; bytes: Uint8Array; image: ImageInfo; usage?: Usage }
  | ({ ok: false } & ImageGenerationFailure);

/** 生成的元数据响应只带图片地址，上限 1 MB。 */
const RESPONSE_LIMIT = 1024 * 1024;
/** 取回原图另限时：取请求超时与 30 秒中的较小者。 */
const DOWNLOAD_TIMEOUT_MS = 30_000;
const SIZE = /^[1-9][0-9]{0,4}x[1-9][0-9]{0,4}$/;
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

function endpoint(baseUrl: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return;
  }

  const loopback = LOOPBACK.includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return;

  // 只填到域名/端口的根地址按 OpenAI 兼容约定补 /v1，避免请求打到网关首页（返回 HTML）。
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = (path || "/v1") + "/images/generations";
  return url;
}

export function imageEndpoint(model: ImageModel): URL | undefined {
  if (
    typeof model.baseUrl !== "string" ||
    typeof model.apiKey !== "string" ||
    typeof model.model !== "string" ||
    !/^[!-~]+$/.test(model.apiKey) ||
    !model.model.trim() ||
    !Number.isSafeInteger(model.timeoutMs) ||
    model.timeoutMs < 1 ||
    model.timeoutMs > 300_000
  )
    return;
  return endpoint(model.baseUrl);
}

function downloadTimeout(model: ImageModel): number {
  return Math.min(model.timeoutMs, DOWNLOAD_TIMEOUT_MS);
}

/** 一次生成可能持续的最长时间：生图请求超时加下载限时。 */
export function imageGenerationDurationMs(model: ImageModel): number {
  return model.timeoutMs + downloadTimeout(model);
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value))
    return value as Record<string, unknown>;
}

function tokenUsage(value: unknown): Usage | undefined {
  const usage = record(value);
  const inputTokens = usage?.input_tokens ?? usage?.prompt_tokens;
  const outputTokens = usage?.output_tokens ?? usage?.completion_tokens;
  if (
    typeof inputTokens === "number" &&
    Number.isSafeInteger(inputTokens) &&
    inputTokens >= 0 &&
    typeof outputTokens === "number" &&
    Number.isSafeInteger(outputTokens) &&
    outputTokens >= 0
  )
    return { inputTokens, outputTokens };
}

function readReply(
  payload: Uint8Array,
): { url: URL; usage?: Usage } | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return;
  }
  const root = record(parsed);
  const data = root?.data;
  const first = Array.isArray(data) ? record(data[0]) : undefined;
  const url = typeof first?.url === "string" ? URL.parse(first.url) : null;
  if (!url) return;
  const usage = tokenUsage(root?.usage);
  return { url, ...(usage && { usage }) };
}

/** 读完整响应体；超过上限时放弃剩余内容并返回 `null`。 */
async function readBytes(
  response: Response,
  limit: number,
): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        void reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

/**
 * 一次 OpenAI 兼容的生图请求：按 `size` 生成一张图并把原图取回本地。
 * 调用方负责排队、取消和落盘；本函数不重试，也不记录任何内容。
 */
export async function generateImage(
  model: ImageModel,
  prompt: string,
  size: string,
  signal?: AbortSignal,
  request?: typeof fetch,
  onPhase?: (phase: ImageGenerationPhase) => void,
): Promise<ImageGeneration & { elapsedMs: number }> {
  const started = performance.now();
  const finish = (result: ImageGeneration) => ({
    ...result,
    elapsedMs: Math.round(performance.now() - started),
  });
  const url = imageEndpoint(model);
  if (!url || !SIZE.test(size) || !prompt.trim())
    return finish({
      ok: false,
      phase: "request",
      reason: "invalid_configuration",
    });
  if (signal?.aborted)
    return finish({ ok: false, phase: "request", reason: "cancelled" });

  let phase: ImageGenerationPhase = "request";
  let deadline = AbortSignal.timeout(model.timeoutMs);
  let combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const failed = (
    reason: ImageModelFailure,
    httpStatus?: number,
  ): ImageGeneration & { elapsedMs: number } =>
    finish({
      ok: false,
      phase,
      reason,
      ...(httpStatus !== undefined && { httpStatus }),
    });
  try {
    const response = await (request ?? fetch)(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${model.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: model.model,
        prompt,
        size,
        n: 1,
        response_format: "url",
        watermark: false,
      }),
      redirect: "manual",
      signal: combined,
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return failed("http", response.status);
    }
    const payload = await readBytes(response, RESPONSE_LIMIT);
    if (!payload) return failed("response_limit");
    const reply = readReply(payload);
    if (!reply) return failed("invalid_response");

    phase = "download";
    onPhase?.(phase);
    if (!downloadAllowed(reply.url, url)) return failed("blocked_url");
    deadline = AbortSignal.timeout(downloadTimeout(model));
    combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const download =
      !request && reply.url.origin !== url.origin
        ? await downloadPublicImage(reply.url, combined)
        : await (request ?? fetch)(reply.url, {
            redirect: "manual",
            signal: combined,
          });
    if (!download.ok) {
      void download.body?.cancel().catch(() => {});
      return failed("http", download.status);
    }
    const bytes = await readBytes(download, MAX_ASSET_BYTES);
    if (!bytes) return failed("response_limit");
    phase = "output";
    onPhase?.(phase);
    const image = readImageInfo(bytes);
    if (!image) return failed("unsupported_image");
    return finish({
      ok: true,
      bytes,
      image,
      ...(reply.usage && { usage: reply.usage }),
    });
  } catch (error) {
    if (error instanceof BlockedImageAddress) return failed("blocked_url");
    if (combined.aborted)
      return failed(
        combined.reason === deadline.reason ? "timeout" : "cancelled",
      );
    return failed("network");
  }
}
