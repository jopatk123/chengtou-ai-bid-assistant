import { test, expect, vi } from "vitest";
import { prepareWritingProject, runModelBody } from "./support/writing-project";
import {
  finalPlan,
  applyFinalChanges,
} from "../../apps/desktop/src/main/modules/writing/final-repairs";
import { trialReview } from "../../apps/desktop/src/main/modules/writing/trial-review";
import { readSectionDraft } from "../../apps/desktop/src/main/modules/writing/section-draft";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
test("逐项评审重试错误引文，批量修复校验整批位置、复核标记和版本", async () => {
  const project = await prepareWritingProject();
  try {
    const {
      folder,
      chapters: [id],
      settingsRevision,
      config,
    } = project;
    const body = (
      await runModelBody(project, id, "巡检安排【待填写】。")
    ).adopt().body;
    const plan = finalPlan(folder);
    const item = plan.criteria.find((c) => c.titles.length)!;
    const reply = (quote: string) => ({
      ok: true as const,
      elapsedMs: 1,
      content: JSON.stringify({
        status: "partial",
        score: 999,
        quote,
        gap: "缺步骤",
        fixes: [{ section: 0, line: 0, fill: "按计划执行" }],
      }),
    });
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValueOnce(reply("错误引文"))
      .mockResolvedValue(reply("巡检安排"));
    const result = await trialReview(
      folder,
      plan.key,
      item.id,
      settingsRevision,
      config,
      send,
    );
    expect(send).toHaveBeenCalledTimes(2);
    expect(result.score).toBeNull();
    const [edit] = result.changes;
    expect(edit.after).toBe("巡检安排按计划执行【待复核：确认补写方案】。");
    expect(() => applyFinalChanges(folder, plan.key, [edit, edit])).toThrow(
      "冲突",
    );
    expect(() =>
      applyFinalChanges(folder, plan.key, [
        { ...edit, after: "巡检安排按计划执行。" },
      ]),
    ).toThrow("复核");
    expect(readSectionDraft(folder, id).adopted?.body).toEqual(body);
    expect(applyFinalChanges(folder, plan.key, [edit])).toBe(1);
    expect(readSectionDraft(folder, id).adopted?.body.paragraphs).toContain(
      edit.after,
    );
    expect(() => applyFinalChanges(folder, plan.key, [edit])).toThrow("已更新");
  } finally {
    project.cleanup();
  }
});

test("补强已采用的整段，确认仅移除指定标记，保留原稿及其他待办", async () => {
  const project = await prepareWritingProject();
  try {
    const {
      folder,
      chapters: [id],
      settingsRevision,
      config,
    } = project;
    const line = "现场调试完成后，项目组在验收前开展联调检查。";
    const extra = "发现异常时登记问题清单，修复后重新联调并记录核验结果。";
    (await runModelBody(project, id, line)).adopt();
    const plan = finalPlan(folder);
    const item = plan.criteria.find((c) => c.titles.length)!;
    const send = vi.fn<typeof completeText>().mockResolvedValue({
      ok: true,
      elapsedMs: 1,
      content: JSON.stringify({
        status: "partial",
        score: 0,
        quote: "联调检查",
        gap: "缺少复测",
        fixes: [{ section: 0, line: 0, append: extra }],
      }),
    });
    const review = await trialReview(
      folder,
      plan.key,
      item.id,
      settingsRevision,
      config,
      send,
    );
    expect(review.changes[0]?.after).toBe(
      line + extra + "【待复核：确认评分补强】",
    );
    expect(applyFinalChanges(folder, plan.key, review.changes)).toBe(1);
    const next = finalPlan(folder);
    expect(next.confirmations).toHaveLength(1);
    expect(() =>
      applyFinalChanges(folder, next.key, [
        { ...next.confirmations[0], after: "修改原稿" },
      ]),
    ).toThrow();
    expect(applyFinalChanges(folder, next.key, next.confirmations)).toBe(1);
    expect(readSectionDraft(folder, id).adopted?.body.paragraphs).toContain(
      line + extra,
    );
    expect(finalPlan(folder).confirmations).toHaveLength(0);
  } finally {
    project.cleanup();
  }
});
