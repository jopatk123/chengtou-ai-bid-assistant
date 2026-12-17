import { readChatStream, type ChatDelta } from "./chat-stream";
import type { TextModelFailure } from "@chengtou/contracts";

/** 网关已验证的输出上限。按实际生成计费。 */
export const textOutputLimit = 32768;

/** 本网关思考档位为 low / high / max，没有 medium，用最低档。 */
export const textReasoningEffort = "low" as const;

export type TextModel = {
  baseUrl: string;
  apiKey: string;
  model: string;
  jsonMode: boolean;
  timeoutMs: number;
  reasoningEffort?: "low" | "medium" | "high";
};

type Message = {
  role: "system" | "user";
  content: string;
};

type Usage = { inputTokens: number; outputTokens: number };

type Completion =
  | { ok: true; content: string; usage?: Usage }
  | { ok: false; reason: TextModelFailure; httpStatus?: number; usage?: Usage };

const responseLimit = 1024 * 1024;

function endpoint(baseUrl: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return;
  }

  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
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
  url.pathname = (path || "/v1") + "/chat/completions";
  return url;
}

export function modelEndpoint(model: TextModel): URL | undefined {
  if (
    typeof model.baseUrl !== "string" ||
    typeof model.apiKey !== "string" ||
    typeof model.model !== "string" ||
    typeof model.jsonMode !== "boolean" ||
    !/^[!-~]+$/.test(model.apiKey) ||
    !model.model.trim() ||
    !Number.isSafeInteger(model.timeoutMs) ||
    model.timeoutMs < 1 ||
    model.timeoutMs > 300_000
  )
    return;
  return endpoint(model.baseUrl);
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value !== null && !Array.isArray(value))
    return value as Record<string, unknown>;
}

function tokenUsage(value: unknown): Usage | undefined {
  const usage = record(value);
  const inputTokens = usage?.prompt_tokens;
  const outputTokens = usage?.completion_tokens;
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

async function readCompletion(response: Response): Promise<Completion> {
  const reader = response.body?.getReader();
  if (!reader) return { ok: false, reason: "invalid_response" };
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > responseLimit) {
        void reader.cancel().catch(() => {});
        return { ok: false, reason: "response_limit" };
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
  parts.push(decoder.decode());

  let payload: Record<string, unknown> | undefined;
  try {
    payload = record(JSON.parse(parts.join("")));
  } catch {
    return { ok: false, reason: "invalid_response" };
  }
  const choices = payload?.choices;
  const choice = Array.isArray(choices) ? record(choices[0]) : undefined;
  const usage = tokenUsage(payload?.usage);
  if (!choice) return { ok: false, reason: "invalid_response", usage };
  if (choice.finish_reason === "content_filter")
    return { ok: false, reason: "content_filter", usage };
  if (choice.finish_reason === "length")
    return { ok: false, reason: "incomplete", usage };
  const content = record(choice.message)?.content;
  if (
    choice.finish_reason !== "stop" ||
    typeof content !== "string" ||
    !content.trim()
  )
    return { ok: false, reason: "invalid_response", usage };
  return { ok: true, content, usage };
}

/** A single request, optionally streaming. The caller owns any retry and output validation. */
export async function completeText(
  model: TextModel,
  messages: readonly Message[],
  maxTokens: number,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
  onDelta?: (delta: ChatDelta) => void,
): Promise<Completion & { elapsedMs: number }> {
  const started = performance.now();
  const finish = (result: Completion) => ({
    ...result,
    elapsedMs: Math.round(performance.now() - started),
  });
  const url = modelEndpoint(model);
  if (!url || !Number.isSafeInteger(maxTokens) || maxTokens < 1)
    return finish({ ok: false, reason: "invalid_configuration" });
  if (signal?.aborted) return finish({ ok: false, reason: "cancelled" });

  const timeout = AbortSignal.timeout(model.timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const post = (stream: boolean) =>
      request(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${model.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: model.model,
          messages,
          max_tokens: maxTokens,
          ...(stream && {
            stream: true,
            stream_options: { include_usage: true },
          }),
          reasoning_effort: model.reasoningEffort ?? textReasoningEffort,
          ...(model.jsonMode
            ? { response_format: { type: "json_object" } }
            : {}),
        }),
        redirect: "manual",
        signal: combined,
      });
    let response = await post(!!onDelta);
    // 兼容明确拒绝流式参数的网关。只在参数被拒绝且尚未生成正文时回退。
    if (onDelta && (response.status === 400 || response.status === 422)) {
      const reader = response.body?.getReader();
      const error = await reader?.read();
      void reader?.cancel().catch(() => {});
      if (
        /\bstream(?:_options|ing)?\b/i.test(
          new TextDecoder().decode(error?.value?.subarray(0, 4096)),
        )
      )
        response = await post(false);
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return finish({ ok: false, reason: "http", httpStatus: response.status });
    }
    if (
      onDelta &&
      response.headers.get("content-type")?.includes("text/event-stream")
    ) {
      const result = await readChatStream(response, responseLimit, onDelta);
      return finish(
        result.ok ? { ...result, usage: tokenUsage(result.usage) } : result,
      );
    }
    return finish(await readCompletion(response));
  } catch {
    if (combined.aborted)
      return finish({
        ok: false,
        reason: combined.reason === timeout.reason ? "timeout" : "cancelled",
      });
    return finish({ ok: false, reason: "network" });
  }
}
