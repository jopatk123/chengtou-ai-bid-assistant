import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { adoptSectionLength } from "../../apps/desktop/src/main/modules/writing/section-length-adopt";
import { readSectionLengthMaterialReview } from "../../apps/desktop/src/main/modules/writing/section-length-material";
import { SectionLengthRunner } from "../../apps/desktop/src/main/modules/writing/section-length-runner";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import {
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "../../apps/desktop/src/main/section-draft";
import {
  deferred,
  prepareWritingProject,
  reply,
  type Completion,
} from "./support/writing-project";

const short = "服务期限为十二个月。";
const long = "服务期限为十二个月，按月复核并留存记录。";
const withTable = [
  long,
  "",
  "表：巡检与复核记录",
  "| 环节 | 记录内容 |",
  "| --- | --- |",
  "| 巡检 | 记录巡检结果 |",
].join("\n");

function adoptBody(folder: string, chapterId: string, paragraphs: string[]) {
  const review = readSectionDraft(folder, chapterId).review;
  if (review.status !== "ready") throw new Error("样本小节应可起草");
  const adopted = adoptSectionCandidate(
    folder,
    chapterId,
    generateSectionCandidate(folder, chapterId, review.basisKey).id,
    null,
  );
  return saveSectionBodyEdit(folder, chapterId, {
    expectedBodyId: adopted.body.id,
    paragraphs,
  });
}

function readyReview(
  folder: string,
  chapterId: string,
  direction: "expand" | "compress" = "expand",
) {
  const review = readSectionLengthMaterialReview(folder, chapterId, direction);
  if (review.status !== "ready") throw new Error("应可准备字数调整材料");
  return review;
}

function resavePlan(
  folder: string,
  chapterId: string,
  basisKey: string,
  planId: string,
) {
  saveSectionWritingPlan(folder, chapterId, {
    basisKey,
    expectedPlanId: planId,
    plan: {
      ...readSectionWritingPlan(folder, chapterId).saved!.plan,
      targetWords: 900,
    },
  });
}

test("核对材料后扩写，候选须人工采用，采用后当前正文切换", async () => {
  const project = await prepareWritingProject();
  try {
    const [a, b] = project.chapters;
    const send = vi.fn<typeof completeText>().mockResolvedValue(reply(long));
    const runner = new SectionLengthRunner(project.config, send);

    // 没有已采用正文时不能调整。
    expect(runner.read(project.folder, b)).toEqual({
      basis: "body_required",
      latest: null,
      candidate: null,
    });
    expect(
      readSectionLengthMaterialReview(project.folder, b, "expand"),
    ).toEqual({ status: "blocked", reason: "body_required" });

    const body = adoptBody(project.folder, a, [short]);
    const review = readyReview(project.folder, a);
    expect(review.data).toMatchObject({
      direction: "expand",
      currentWords: 9,
      currentBody: short,
    });
    expect(review.data.targetWords).toBeGreaterThan(9);
    expect(
      readyReview(project.folder, a, "compress").data.targetWords,
    ).toBeLessThan(9);

    const runId = randomUUID();
    const result = await runner.adjust(project.folder, a, {
      runId,
      reviewKey: review.reviewKey,
      settingsRevision: project.settingsRevision,
      direction: "expand",
    });
    expect(result).toMatchObject({
      status: "stored",
      run: {
        id: runId,
        status: "completed",
        direction: "expand",
        currentWords: 9,
        model: "test-model",
      },
    });

    // 发送的只有材料本身：含当前正文，不含凭据和本机出处。
    const sent = send.mock.calls[0][1][1].content;
    expect(JSON.parse(sent)).toMatchObject({
      direction: "expand",
      currentWords: 9,
      currentBody: short,
    });
    expect(sent).not.toMatch(/development-key|fileId/);

    const state = runner.read(project.folder, a);
    expect(state.basis).toBe("ready");
    expect(state.candidate).toMatchObject({
      id: runId,
      direction: "expand",
      currentWords: 9,
      words: 18,
      needsReview: false,
    });
    expect(state.latest).toMatchObject({ id: runId, status: "completed" });
    // 调整不自动采用，当前正文仍是原文。
    expect(
      readSectionDraft(project.folder, a).adopted?.body.paragraphs,
    ).toEqual([short]);

    const adopted = adoptSectionLength(project.folder, a, {
      candidateId: runId,
      expectedBodyId: body.body.id,
    });
    expect(adopted.candidate).toMatchObject({
      origin: "text_model",
      modelRunId: runId,
    });
    expect(adopted.body.paragraphs).toEqual([long]);
    const after = readSectionDraft(project.folder, a);
    expect(after.adopted?.body.paragraphs).toEqual([long]);
    expect(after.adoptedNeedsReview).toBe(false);
    // 当前正文已换成调整后的正文，旧候选不再匹配当前依据。
    expect(runner.read(project.folder, a)).toMatchObject({
      basis: "ready",
      candidate: { id: runId, needsReview: true },
    });
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    project.cleanup();
  }
});

test("计划或当前正文变化后，旧批准不再覆盖新材料，也不能采用旧候选", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const send = vi.fn<typeof completeText>().mockResolvedValue(reply(long));
    const runner = new SectionLengthRunner(project.config, send);
    const body = adoptBody(project.folder, a, [short]);
    const review = readyReview(project.folder, a);
    const runId = randomUUID();
    await runner.adjust(project.folder, a, {
      runId,
      reviewKey: review.reviewKey,
      settingsRevision: project.settingsRevision,
      direction: "expand",
    });

    // 计划变更后候选待复核，旧核对不再可发送。
    const plan = project.plans.get(a)!;
    resavePlan(project.folder, a, plan.basisKey, plan.id);
    expect(runner.read(project.folder, a).candidate?.needsReview).toBe(true);
    expect(() =>
      adoptSectionLength(project.folder, a, {
        candidateId: runId,
        expectedBodyId: body.body.id,
      }),
    ).toThrow("请重新调整并核对");
    expect(
      await runner.adjust(project.folder, a, {
        runId: randomUUID(),
        reviewKey: review.reviewKey,
        settingsRevision: project.settingsRevision,
        direction: "expand",
      }),
    ).toEqual({ status: "input_changed" });
    expect(send).toHaveBeenCalledTimes(1);

    // 新材料下重新调整后，手工改写正文又让候选失效。
    const fresh = readyReview(project.folder, a);
    const second = randomUUID();
    await runner.adjust(project.folder, a, {
      runId: second,
      reviewKey: fresh.reviewKey,
      settingsRevision: project.settingsRevision,
      direction: "expand",
    });
    const edited = saveSectionBodyEdit(project.folder, a, {
      expectedBodyId: body.body.id,
      paragraphs: [long],
    });
    expect(runner.read(project.folder, a).candidate).toMatchObject({
      id: second,
      needsReview: true,
    });
    expect(() =>
      adoptSectionLength(project.folder, a, {
        candidateId: second,
        expectedBodyId: edited.body.id,
      }),
    ).toThrow("请重新调整并核对");
    expect(() =>
      adoptSectionLength(project.folder, a, {
        candidateId: randomUUID(),
        expectedBodyId: edited.body.id,
      }),
    ).toThrow("请重新调整并核对");
    expect(() =>
      adoptSectionLength(project.folder, a, {
        candidateId: "not-a-candidate",
        expectedBodyId: edited.body.id,
      }),
    ).toThrow("调整候选编号无效");
    expect(
      readSectionDraft(project.folder, a).adopted?.body.paragraphs,
    ).toEqual([long]);
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    project.cleanup();
  }
});

test("生成途中当前正文变化时记为待复核且不保存候选；同一小节不可并发", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const pending = deferred();
    const send = vi
      .fn<typeof completeText>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(reply(long));
    const runner = new SectionLengthRunner(project.config, send);
    const body = adoptBody(project.folder, a, [short]);
    const review = readyReview(project.folder, a);
    const runId = randomUUID();
    const running = runner.adjust(project.folder, a, {
      runId,
      reviewKey: review.reviewKey,
      settingsRevision: project.settingsRevision,
      direction: "expand",
    });
    expect(
      await runner.adjust(project.folder, a, {
        runId: randomUUID(),
        reviewKey: review.reviewKey,
        settingsRevision: project.settingsRevision,
        direction: "expand",
      }),
    ).toEqual({ status: "already_running" });

    saveSectionBodyEdit(project.folder, a, {
      expectedBodyId: body.body.id,
      paragraphs: [long],
    });
    pending.resolve(reply(long));
    expect(await running).toMatchObject({
      status: "stored",
      run: { id: runId, status: "input_changed" },
    });
    expect(runner.read(project.folder, a).candidate).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    project.cleanup();
  }
});

test("不合规回复记为失败且不保存候选，取消中的请求记为已取消", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValueOnce(reply(short))
      .mockResolvedValueOnce(reply(withTable))
      .mockResolvedValueOnce(reply(long + "development-key"));
    const runner = new SectionLengthRunner(project.config, send);
    adoptBody(project.folder, a, [short]);
    const review = readyReview(project.folder, a);
    const request = () => ({
      runId: randomUUID(),
      reviewKey: review.reviewKey,
      settingsRevision: project.settingsRevision,
      direction: "expand" as const,
    });

    // 扩写却变短、凭空加表、回显凭据：都只记失败，不留候选。
    for (const failure of [
      { phase: "output", reason: "length_direction" },
      { phase: "output", reason: "table_changed" },
      { phase: "output", reason: "credential_echo" },
    ]) {
      const result = await runner.adjust(project.folder, a, request());
      expect(result).toMatchObject({
        status: "stored",
        run: { status: "failed", failure },
      });
      expect(runner.read(project.folder, a).candidate).toBeNull();
    }

    const tasks = runner.list(project.folder, project.id);
    expect(tasks).toHaveLength(3);
    expect(tasks[0]).toMatchObject({
      projectId: project.id,
      projectName: "批量写作测试",
      chapterId: a,
      direction: "expand",
      currentWords: 9,
      status: "failed",
    });

    send.mockReset();
    send.mockImplementation((_model, _messages, _tokens, signal) =>
      signal
        ? new Promise<Completion>((done) =>
            signal.addEventListener(
              "abort",
              () => done({ ok: false, elapsedMs: 5, reason: "cancelled" }),
              { once: true },
            ),
          )
        : Promise.resolve(reply(long)),
    );
    const cancelId = randomUUID();
    const cancelling = runner.adjust(project.folder, a, {
      ...request(),
      runId: cancelId,
    });
    expect(runner.cancel(project.folder, a, cancelId)).toBe(true);
    expect(await cancelling).toMatchObject({
      status: "stored",
      run: { id: cancelId, status: "cancelled" },
    });
    expect(runner.cancel(project.folder, a, randomUUID())).toBe(false);
    expect(runner.read(project.folder, a).candidate).toBeNull();
  } finally {
    project.cleanup();
  }
});

test("正文含敏感标注或已无可压缩余量时不准备材料，也不发起请求", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const send = vi.fn<typeof completeText>().mockResolvedValue(reply(long));
    const runner = new SectionLengthRunner(project.config, send);
    adoptBody(project.folder, a, ["联系电话：138 0000 0000"]);
    expect(
      readSectionLengthMaterialReview(project.folder, a, "expand"),
    ).toEqual({ status: "blocked", reason: "sensitive_material" });
    expect(
      await runner.adjust(project.folder, a, {
        runId: randomUUID(),
        reviewKey: "0".repeat(64),
        settingsRevision: project.settingsRevision,
        direction: "expand",
      }),
    ).toEqual({ status: "blocked", reason: "sensitive_material" });

    // 只剩一个字时压缩不出更短的正文。
    adoptBody(project.folder, a, ["好"]);
    expect(
      readSectionLengthMaterialReview(project.folder, a, "compress"),
    ).toEqual({ status: "blocked", reason: "length_unavailable" });
    expect(readyReview(project.folder, a).data.currentWords).toBe(1);

    // 请求与配置不合规时不触碰模型。
    const review = readyReview(project.folder, a);
    expect(
      await runner.adjust(project.folder, a, {
        runId: "not-a-run",
        reviewKey: review.reviewKey,
        settingsRevision: project.settingsRevision,
        direction: "expand",
      }),
    ).toEqual({ status: "invalid_request" });
    expect(
      await runner.adjust(project.folder, a, {
        runId: randomUUID(),
        reviewKey: review.reviewKey,
        settingsRevision: project.settingsRevision,
        direction: "sideways" as never,
      }),
    ).toEqual({ status: "invalid_request" });
    expect(
      await runner.adjust(project.folder, a, {
        runId: randomUUID(),
        reviewKey: review.reviewKey,
        settingsRevision: "0".repeat(64),
        direction: "expand",
      }),
    ).toEqual({ status: "settings_changed" });
    expect(send).not.toHaveBeenCalled();
  } finally {
    project.cleanup();
  }
});

test("采用调整后的正文后计划变化，已采用正文待复核，字数调整随之阻断", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const send = vi.fn<typeof completeText>().mockResolvedValue(reply(long));
    const runner = new SectionLengthRunner(project.config, send);
    const body = adoptBody(project.folder, a, [short]);
    const review = readyReview(project.folder, a);
    const runId = randomUUID();
    await runner.adjust(project.folder, a, {
      runId,
      reviewKey: review.reviewKey,
      settingsRevision: project.settingsRevision,
      direction: "expand",
    });
    adoptSectionLength(project.folder, a, {
      candidateId: runId,
      expectedBodyId: body.body.id,
    });
    expect(runner.read(project.folder, a).basis).toBe("ready");

    const plan = project.plans.get(a)!;
    resavePlan(project.folder, a, plan.basisKey, plan.id);
    expect(readSectionDraft(project.folder, a).adoptedNeedsReview).toBe(true);
    expect(runner.read(project.folder, a).basis).toBe("body_stale");
    expect(
      readSectionLengthMaterialReview(project.folder, a, "expand"),
    ).toEqual({ status: "blocked", reason: "body_stale" });
  } finally {
    project.cleanup();
  }
});

test("未迁移到字数调整表的项目不列出字数调整任务", async () => {
  const project = await prepareWritingProject();
  try {
    const [a] = project.chapters;
    const runner = new SectionLengthRunner(
      project.config,
      vi.fn<typeof completeText>().mockResolvedValue(reply(long)),
    );
    adoptBody(project.folder, a, [short]);
    const review = readyReview(project.folder, a);
    await runner.adjust(project.folder, a, {
      runId: randomUUID(),
      reviewKey: review.reviewKey,
      settingsRevision: project.settingsRevision,
      direction: "expand",
    });
    expect(runner.list(project.folder, project.id)).toHaveLength(1);

    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec("DROP TABLE section_length_run; PRAGMA user_version=36;");
    } finally {
      db.close();
    }
    expect(runner.list(project.folder, project.id)).toEqual([]);
  } finally {
    project.cleanup();
  }
});
