/** 只转发模型正文。推理阶段只通知状态，不保留推理文本。 */
export type ChatDelta = { type: "thinking" } | { type: "text"; text: string };

/** OpenAI 兼容 SSE。网络分块可能切在汉字、换行或 JSON 字段中间。 */
export async function readChatStream(
  response: Response,
  limit: number,
  emit: (delta: ChatDelta) => void,
) {
  const reader = response.body?.getReader();
  if (!reader) return { ok: false, reason: "invalid_response" } as const;
  const decoder = new TextDecoder();
  let bytes = 0;
  let pending = "";
  let content = "";
  let thinking = false;
  let done = false;
  let stopped = false;
  let usage: unknown;
  function result() {
    if (!stopped || !content.trim())
      return { ok: false, reason: "invalid_response" } as const;
    return { ok: true, content, usage } as const;
  }
  try {
    while (!done) {
      const chunk = await reader.read();
      done = chunk.done;
      bytes += chunk.value?.byteLength ?? 0;
      // 每个 token 都可能附带完整的 SSE 事件头，按传输字节单独限量。
      if (bytes > limit * 16)
        return { ok: false, reason: "response_limit" } as const;
      pending += decoder.decode(chunk.value, { stream: !done });
      const lines = pending.split("\n");
      pending = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") return result();
        let event;
        try {
          event = JSON.parse(data);
        } catch {
          return { ok: false, reason: "invalid_response" } as const;
        }
        if (event?.error)
          return { ok: false, reason: "invalid_response" } as const;
        if (event?.usage) usage = event.usage;
        if (stopped) continue;
        const choice = event?.choices?.[0];
        const delta = choice?.delta;
        if (!thinking && delta?.reasoning_content) {
          thinking = true;
          emit({ type: "thinking" });
        }
        const text = delta?.content;
        if (typeof text === "string" && text) {
          content += text;
          if (content.length > limit)
            return { ok: false, reason: "response_limit" } as const;
          emit({ type: "text", text });
        }
        if (choice?.finish_reason === "length")
          return { ok: false, reason: "incomplete" } as const;
        if (choice?.finish_reason === "content_filter")
          return { ok: false, reason: "content_filter" } as const;
        if (choice?.finish_reason) {
          if (choice.finish_reason !== "stop")
            return { ok: false, reason: "invalid_response" } as const;
          stopped = true;
        }
      }
    }
    return result();
  } finally {
    if (!done) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
