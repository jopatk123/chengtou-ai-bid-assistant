import { expect, test, vi } from "vitest";
import {
  completeText,
  type TextModel,
} from "../../apps/desktop/src/main/infra/ai/chat-completions";

const model: TextModel = {
  baseUrl: "https://model.invalid/v1/",
  apiKey: "test-key",
  model: "test-model",
  jsonMode: true,
  timeoutMs: 1_000,
};
const messages = [{ role: "user", content: "输出 JSON" }] as const;

test("sends JSON mode to the configured provider and reads the final reply and usage", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      choices: [
        {
          finish_reason: "stop",
          message: { content: '{"result":"可用"}', reasoning_content: "omit" },
        },
      ],
      usage: { prompt_tokens: 11, completion_tokens: 22 },
    }),
  );

  await expect(
    completeText(model, messages, 512, undefined, request),
  ).resolves.toMatchObject({
    ok: true,
    content: '{"result":"可用"}',
    usage: { inputTokens: 11, outputTokens: 22 },
  });
  const [url, init] = request.mock.calls[0];
  expect(String(url)).toBe("https://model.invalid/v1/chat/completions");
  expect(init?.headers).toMatchObject({ Authorization: "Bearer test-key" });
  expect(init?.redirect).toBe("manual");
  expect(JSON.parse(String(init?.body))).toEqual({
    model: "test-model",
    messages,
    max_tokens: 512,
    response_format: { type: "json_object" },
  });
});

test.each([
  ["https://model.invalid", "https://model.invalid/v1/chat/completions"],
  ["https://model.invalid/", "https://model.invalid/v1/chat/completions"],
  [
    "https://model.invalid/api/v1",
    "https://model.invalid/api/v1/chat/completions",
  ],
])("只填根地址时按 OpenAI 兼容约定补 /v1（%s）", async (baseUrl, expected) => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: "OK" } }],
    }),
  );
  await expect(
    completeText({ ...model, baseUrl }, messages, 512, undefined, request),
  ).resolves.toMatchObject({ ok: true, content: "OK" });
  const [url] = request.mock.calls[0];
  expect(String(url)).toBe(expected);
});

test.each([
  "http://model.invalid/v1",
  "https://user@model.invalid/v1",
  "https://model.invalid/v1?mode=unsafe",
])(
  "rejects an unsupported endpoint before sending a request (%s)",
  async (baseUrl) => {
    const request = vi.fn<typeof fetch>();
    await expect(
      completeText({ ...model, baseUrl }, messages, 512, undefined, request),
    ).resolves.toMatchObject({ ok: false, reason: "invalid_configuration" });
    expect(request).not.toHaveBeenCalled();
  },
);

test("reports provider errors without forwarding their response body", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response("private echo of prompt or key", { status: 429 }),
    );
  const result = await completeText(model, messages, 512, undefined, request);
  expect(result).toEqual({
    ok: false,
    reason: "http",
    httpStatus: 429,
    elapsedMs: expect.any(Number),
  });
});

test.each([
  {
    response: Response.json({
      choices: [{ finish_reason: "length", message: { content: "{}" } }],
    }),
    reason: "incomplete",
  },
  {
    response: Response.json({
      choices: [
        { finish_reason: "content_filter", message: { content: "{}" } },
      ],
    }),
    reason: "content_filter",
  },
  { response: new Response("not JSON"), reason: "invalid_response" },
  { response: new Response("中".repeat(350_000)), reason: "response_limit" },
])(
  "rejects an unusable provider response as $reason",
  async ({ response, reason }) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(response);
    await expect(
      completeText(model, messages, 512, undefined, request),
    ).resolves.toMatchObject({ ok: false, reason });
  },
);

test("distinguishes a user cancellation from a request timeout", async () => {
  const request = vi.fn<typeof fetch>((_, init) => {
    return new Promise((_, reject) => {
      init?.signal?.addEventListener(
        "abort",
        () => reject(init.signal?.reason),
        {
          once: true,
        },
      );
    });
  });
  const controller = new AbortController();
  const pending = completeText(
    model,
    messages,
    512,
    controller.signal,
    request,
  );
  controller.abort();
  await expect(pending).resolves.toMatchObject({
    ok: false,
    reason: "cancelled",
  });
  await expect(
    completeText(
      { ...model, timeoutMs: 10 },
      messages,
      512,
      undefined,
      request,
    ),
  ).resolves.toMatchObject({ ok: false, reason: "timeout" });
});

test("明确指定高强度推理时发给网关", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: "{}" } }],
    }),
  );
  await completeText(
    { ...model, reasoningEffort: "high" },
    messages,
    16384,
    undefined,
    request,
  );
  expect(
    JSON.parse(String(request.mock.calls[0][1]?.body)).reasoning_effort,
  ).toBe("high");
});
