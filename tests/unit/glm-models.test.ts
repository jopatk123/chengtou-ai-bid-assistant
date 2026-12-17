import { expect, test } from "vitest";
import {
  isGlm53FlashX,
  textOutputLimit,
  textReasoningEffort,
  withTextGeneration,
} from "../../apps/desktop/src/main/infra/ai/glm-models";
import type { TextModel } from "../../apps/desktop/src/main/infra/ai/chat-completions";

const base: TextModel = {
  baseUrl: "https://model.invalid/v1",
  apiKey: "test-key",
  model: "glm-5.4",
  jsonMode: true,
  timeoutMs: 60_000,
};

test.each([
  ["glm-5.3-flashx", true],
  ["GLM-5.3-FLASHX", true],
  ["glm-5.3-flash", false],
  ["glm-5.4", false],
] as const)("%s 识别 FlashX", (name, flashX) => {
  expect(isGlm53FlashX(name)).toBe(flashX);
});

test("文本生成统一使用 32768 上限和最低思考档", () => {
  expect(textOutputLimit).toBe(32768);
  expect(textReasoningEffort).toBe("low");
  const flash = withTextGeneration({ ...base, model: "glm-5.3-flashx" });
  expect(flash).toMatchObject({
    timeoutMs: 180_000,
    reasoningEffort: "low",
  });
  expect(base.timeoutMs).toBe(60_000);
  expect(withTextGeneration(base)).toMatchObject({
    timeoutMs: 180_000,
    reasoningEffort: "low",
  });
  expect(
    withTextGeneration({ ...base, model: "other", timeoutMs: 10_000 }),
  ).toMatchObject({
    timeoutMs: 10_000,
    reasoningEffort: "low",
  });
});
