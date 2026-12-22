import { test, expect, vi } from "vitest";
import { assistSection } from "../../apps/desktop/src/main/modules/writing/section-assist";
import { readSectionModelMaterial } from "../../apps/desktop/src/main/modules/writing/section-model-material";
import { readSectionDraft } from "../../apps/desktop/src/main/modules/writing/section-draft";
import { prepareWritingProject, runModelBody } from "./support/writing-project";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
test("审稿引用须来自本文，改写仅发送所选内容，结果不会直接落稿", async () => {
  const project = await prepareWritingProject();
  try {
    const {
      folder,
      chapters: [id],
      settingsRevision,
      config,
    } = project;
    const body = (
      await runModelBody(project, id, "检查记录。另有其他安排。")
    ).adopt().body;
    const material = readSectionModelMaterial(folder, id);
    if (material.status !== "ready") throw new Error("材料缺失");
    const base = {
      bodyId: body.id,
      settingsRevision,
      reviewKey: material.reviewKey,
    };
    const send = vi.fn<typeof completeText>();
    const answer = (quote: string) => ({
      ok: true as const,
      elapsedMs: 10,
      content: JSON.stringify({
        items: material.data.criteria.map((_, index) => ({
          index,
          quote,
          status: "partial",
          gap: "没有周期",
          supplement: "周期【待核实】",
        })),
      }),
    });
    send
      .mockResolvedValueOnce(answer("检查记录"))
      .mockResolvedValueOnce(answer("编造的证据"))
      .mockResolvedValueOnce({
        ok: true,
        elapsedMs: 10,
        content: JSON.stringify({ replacement: "查验" }),
      });
    const review = () =>
      assistSection(folder, id, { ...base, mode: "review" }, config, send);
    expect(await review()).toMatchObject({
      mode: "review",
      items: [expect.objectContaining({ gap: "没有周期" })],
    });
    await expect(review()).rejects.toThrow("引用");
    const request = {
      ...base,
      mode: "rewrite" as const,
      start: 0,
      end: 2,
      instruction: "润色",
    };
    expect(await assistSection(folder, id, request, config, send)).toEqual({
      mode: "rewrite",
      replacement: "查验",
    });
    expect(JSON.parse(send.mock.calls[2][1][1].content)).toEqual({
      text: "检查",
      instruction: "润色",
      format: "Markdown",
    });
    await expect(
      assistSection(folder, id, { ...request, bodyId: "stale" }, config, send),
    ).rejects.toThrow("变化");
    expect(send).toHaveBeenCalledTimes(3);
    expect(readSectionDraft(folder, id).adopted?.body).toEqual(body);
  } finally {
    project.cleanup();
  }
});
