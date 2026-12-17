import { expect, test } from "vitest";
import { buildMessages } from "../../packages/prompts/src/outline.initial/v1";
import { requestOutline } from "../../apps/desktop/src/main/modules/outline/initial-outline";
import type { TextModel } from "../../apps/desktop/src/main/infra/ai/chat-completions";

const messages = buildMessages(
  ["技术方案"],
  [{ name: "组织", points: 8, criterion: "人员齐全" }],
);
const ok = {
  ok: true as const,
  content: JSON.stringify({ chapters: [] }),
  elapsedMs: 1,
};

function model(name: string, timeoutMs = 60_000): TextModel {
  return {
    baseUrl: "https://model.invalid/v1",
    apiKey: "test-key",
    model: name,
    jsonMode: true,
    timeoutMs,
  };
}

test("目录一次使用统一输出上限和最低思考档", async () => {
  const limits: number[] = [];
  const value = await requestOutline(
    model("glm-5.3-flashx"),
    messages,
    async (config, _, limit) => {
      expect(config.reasoningEffort).toBe("low");
      expect(config.timeoutMs).toBe(180_000);
      limits.push(limit);
      return ok;
    },
  );
  expect(value).toEqual({ chapters: [] });
  expect(limits).toEqual([32768]);
});

test("达到上限时直接失败，不发起第二次调用", async () => {
  let calls = 0;
  await expect(
    requestOutline(model("glm-5.4"), messages, async (config, _, limit) => {
      calls++;
      expect(config.timeoutMs).toBe(180_000);
      expect(limit).toBe(32768);
      return { ok: false, reason: "incomplete", elapsedMs: 2 };
    }),
  ).rejects.toThrow("目录生成达到输出长度上限");
  expect(calls).toBe(1);
});

test("非截断失败不改动传入配置", async () => {
  const source = model("test-model", 12_000);
  let calls = 0;
  await expect(
    requestOutline(source, messages, async (config) => {
      calls++;
      expect(config.timeoutMs).toBe(12_000);
      return { ok: false, reason: "timeout", elapsedMs: 2 };
    }),
  ).rejects.toThrow("目录模型调用失败");
  expect(calls).toBe(1);
  expect(source.timeoutMs).toBe(12_000);
});
