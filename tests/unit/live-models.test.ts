import { expect, test, vi } from "vitest";
import { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import {
  startTextPreview,
  watchModels,
} from "../../apps/desktop/src/main/infra/ai/live-models";

const model = {
  model: "test",
  apiKey: "fixture-key",
  baseUrl: "https://model.invalid/v1",
  timeoutMs: 5000,
  jsonMode: true,
};
const messages = [{ role: "user", content: "测试" }] as const;
function event(delta: object, finish_reason: string | null = null) {
  return (
    "data: " +
    JSON.stringify({ choices: [{ delta, finish_reason }] }) +
    "\r\n\r\n"
  );
}
function stream(text: string, bytewise = false) {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        if (bytewise)
          for (const b of bytes) controller.enqueue(Uint8Array.of(b));
        else controller.enqueue(bytes);
        controller.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
  );
}

test("跨字节流式读取中文，仅展示正文和思考状态，保留尾部用量", async () => {
  const notify = vi.fn();
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      stream(
        ": keepalive\n" +
          event({ reasoning_content: "隐藏内容" }) +
          event({ content: "第一" }) +
          event({ content: "条" }, "stop") +
          'data: {"choices":[],"usage":{"prompt_tokens":9,"completion_tokens":8}}\n\ndata: [DONE]',
        true,
      ),
    );
  const reply = await completeText(
    model,
    messages,
    512,
    undefined,
    request,
    notify,
  );
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({
    stream: true,
    stream_options: { include_usage: true },
  });
  expect(reply).toMatchObject({
    ok: true,
    content: "第一条",
    usage: { inputTokens: 9, outputTokens: 8 },
  });
  expect(notify.mock.calls.flat()).toEqual([
    { type: "thinking" },
    { type: "text", text: "第一" },
    { type: "text", text: "条" },
  ]);
});

test.each([
  [event({ content: "部分" }, "length"), "incomplete"],
  [event({}, "content_filter"), "content_filter"],
  [event({ content: "部分" }) + "data: [DONE]\n", "invalid_response"],
  [event({ content: "部分" }), "invalid_response"],
  ["data: not-json\n", "invalid_response"],
])("不将不完整的流写成成功结果 %s", async (data, reason) => {
  const result = await completeText(
    model,
    messages,
    512,
    undefined,
    async () => stream(data),
    vi.fn(),
  );
  expect(result).toMatchObject({ ok: false, reason });
});

test("流式参数被拒绝时兼容普通 JSON 网关", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response("stream unsupported", { status: 400 }))
    .mockResolvedValueOnce(
      Response.json({
        choices: [{ finish_reason: "stop", message: { content: "完成" } }],
      }),
    );
  expect(
    await completeText(model, messages, 512, undefined, request, vi.fn()),
  ).toMatchObject({ ok: true, content: "完成" });
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).not.toHaveProperty(
    "stream",
  );
});

test("多个任务独立预览，长文只展示末尾，结束时清除预览", async () => {
  vi.useFakeTimers();
  const listener = vi.fn();
  const stop = watchModels(listener);
  const first = startTextPreview("章节写作", model);
  const second = startTextPreview("生成目录", model);
  try {
    const content = "正文".repeat(3500) + model.apiKey;
    expect(
      await first.send(model, messages, 8192, undefined, async () =>
        stream(event({ content }, "stop")),
      ),
    ).toMatchObject({ ok: true, content });
    vi.advanceTimersByTime(200);
    const snapshot = listener.mock.lastCall![0];
    expect(snapshot).toMatchObject([
      { title: "章节写作", phase: "writing" },
      { title: "生成目录", phase: "waiting" },
    ]);
    expect(snapshot[0].text.length).toBeLessThanOrEqual(6000);
    expect(JSON.stringify(snapshot)).not.toContain(model.apiKey);
    first.finish();
    expect(listener.mock.lastCall![0]).toHaveLength(1);
  } finally {
    second.finish();
    if (listener.mock.lastCall?.[0]?.length) first.finish();
    stop();
    vi.useRealTimers();
  }
  expect(listener.mock.lastCall![0]).toEqual([]);
});
