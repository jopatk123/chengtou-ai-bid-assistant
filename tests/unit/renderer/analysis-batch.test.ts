import { expect, test } from "vitest";
import { runPending } from "../../../apps/desktop/src/renderer/features/workbench/steps/analysis/runPending";

test("停止时保留当前单项，剩余项可在下一次执行", async () => {
  const controller = new AbortController();
  const published: string[] = [];
  const keys = ["评分", "概述", "甲方"];
  const count = await runPending(keys, controller.signal, async (key) => {
    controller.abort();
    await Promise.resolve();
    published.push(key);
  });
  expect(count).toBe(1);
  expect(published).toEqual(["评分"]);
  await runPending(
    keys.slice(count),
    new AbortController().signal,
    async (key) => {
      published.push(key);
    },
  );
  expect(published).toEqual(keys);
});
