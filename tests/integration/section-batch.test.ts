import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test, vi } from "vitest";
import type { SectionBatchState } from "@chengtou/contracts";
import {
  confirmAnalysis,
  runAnalysis,
} from "../../apps/desktop/src/main/analysis-results";
import {
  confirmScope,
  projectScopes,
} from "../../apps/desktop/src/main/bid-scopes";
import { runDelivery } from "../../apps/desktop/src/main/delivery";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";
import { SectionBatchRunner } from "../../apps/desktop/src/main/modules/writing/section-batch-runner";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { outlineCandidates } from "../../apps/desktop/src/main/outline-candidates";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/outline-confirmation";
import { saveOutlineDraft } from "../../apps/desktop/src/main/outline-draft";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "../../apps/desktop/src/main/outline-score-mapping";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../../apps/desktop/src/main/project-facts";
import { runProjectInfo } from "../../apps/desktop/src/main/project-info";
import { runProjectOverview } from "../../apps/desktop/src/main/project-overview";
import { importDocx } from "../../apps/desktop/src/main/project-sources";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { runPurchaser } from "../../apps/desktop/src/main/purchaser";
import { runResponseRequirements } from "../../apps/desktop/src/main/response-requirements";
import { readSectionDraft } from "../../apps/desktop/src/main/section-draft";
import { convertDocx } from "../../apps/desktop/src/main/source-conversion";
import {
  extractTechnicalScores,
  technicalScores,
} from "../../apps/desktop/src/main/technical-scores";
import {
  confirmRange,
  previewRange,
} from "../../apps/desktop/src/main/working-range";

type Completion = Awaited<ReturnType<typeof completeText>>;

function reply(body: string): Completion {
  return {
    ok: true,
    content: JSON.stringify({
      format: "markdown",
      body,
      citationIds: ["source-1"],
    }),
    elapsedMs: 12,
    usage: { inputTokens: 20, outputTokens: 30 },
  };
}

function deferred() {
  let resolve!: (value: Completion) => void;
  const promise = new Promise<Completion>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function prepareProject() {
  const root = mkdtempSync(join(tmpdir(), "section-batch-"));
  const store = new ProjectStore(root);
  const { id } = store.create("批量写作测试");
  const folder = store.projectFolder(id);
  const { sourceId } = await importDocx(
    folder,
    resolve("resources/fixtures/lot-scores.docx"),
  );
  await convertDocx(folder, sourceId);
  const scope = projectScopes(folder);
  confirmScope(folder, scope.revision, scope.candidates[1].id);
  const scopeVersion = confirmRange(folder, previewRange(folder).token);
  for (const run of [
    runProjectInfo,
    runProjectOverview,
    runPurchaser,
    runDelivery,
    runResponseRequirements,
  ])
    run(folder, scopeVersion);

  runAnalysis(folder, "techRequirements", scopeVersion, (copy) => {
    const scores = extractTechnicalScores(copy);
    const base = scores.items[0];
    return {
      ...scores,
      items: [
        {
          ...base,
          id: "inspection",
          name: "巡检评分",
          points: 11,
          criterion: "按巡检记录核对",
        },
        {
          ...base,
          id: "repair",
          name: "修复评分",
          points: 13,
          criterion: "按修复工序验收",
        },
        {
          ...base,
          id: "not-applicable",
          name: "测试排除标记",
          criterion: "此项不应用于正文",
        },
      ],
    };
  });
  confirmAnalysis(folder, {
    scopeVersion,
    versions: {
      projectInfo: 1,
      projectOverview: 1,
      partAInfo: 1,
      techRequirements: 1,
      deliveryAndServiceRequirements: 1,
      responseFileRequirements: 1,
    },
  });
  const { confirmedAt, analysisRevision } = technicalScores(folder);
  const [a, b] = outlineCandidates(folder, scopeVersion, confirmedAt!);
  saveOutlineDraft(folder, {
    scopeVersion,
    analysisConfirmedAt: confirmedAt!,
    analysisRevision: analysisRevision!,
    expectedVersion: 0,
    candidateIds: [a.id, b.id],
  });
  const { basisKey } = readOutlineScoreMappings(folder)!;
  for (const [scoreId, chapterId] of [
    ["inspection", a.id],
    ["repair", b.id],
  ]) {
    saveOutlineScoreMapping(folder, {
      basisKey,
      scoreId,
      decision: { kind: "chapter", chapterId },
    });
  }
  saveOutlineScoreMapping(folder, {
    basisKey,
    scoreId: "not-applicable",
    decision: { kind: "not_applicable", reason: "样本仅验证适用项" },
  });
  confirmOutlineSelection(
    folder,
    readOutlineSelection(folder).review!.reviewKey,
  );
  const period = readServicePeriod(folder).review;
  if (period.status !== "ready") throw new Error("样本服务期限应可确认");
  confirmServicePeriod(folder, period.reviewKey);

  const plans = new Map<string, { id: string; basisKey: string }>();
  for (const chapterId of [a.id, b.id]) {
    const state = readSectionWritingPlan(folder, chapterId);
    if (state.review.status !== "ready") throw new Error("样本计划应可起草");
    const saved = saveSectionWritingPlan(folder, chapterId, {
      basisKey: state.review.basisKey,
      expectedPlanId: null,
      plan: state.review.suggestion,
    });
    plans.set(chapterId, { id: saved.id, basisKey: state.review.basisKey });
  }

  const config = new TextModelSettingsStore(join(root, "test-config"));
  const empty = config.read();
  if (empty.status !== "empty") throw new Error("配置应从空值开始");
  const savedConfig = config.save({
    expectedRevision: empty.revision,
    model: {
      baseUrl: "https://model.invalid/v1",
      model: "test-model",
      jsonMode: true,
      timeoutMs: 1000,
    },
    apiKey: "development-key",
  });
  if (savedConfig.status !== "saved") throw new Error("测试配置保存失败");

  return {
    root,
    folder,
    id,
    chapters: [a.id, b.id],
    plans,
    config,
    settingsRevision: savedConfig.settings.revision,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

async function until(
  read: () => SectionBatchState | null,
  done: (state: SectionBatchState) => boolean,
) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const state = read();
    if (state && done(state)) return state;
    await new Promise((done) => setTimeout(done, 5));
  }
  throw new Error("批量未在预期时间内结束");
}

test("预览列出可发送小节，核对版本后按顺序生成且不自动采用", async () => {
  const project = await prepareProject();
  try {
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValue(reply("正文一"));
    const models = new SectionModelRunner(project.config, send);
    const batch = new SectionBatchRunner(models, project.config);
    const [a, b] = project.chapters;

    const preview = batch.preview(project.folder);
    expect(preview.map(({ chapterId, status }) => [chapterId, status])).toEqual(
      [
        [a, "ready"],
        [b, "ready"],
      ],
    );
    expect(preview[0]).toMatchObject({ hasCandidate: false, running: false });
    expect(preview[0].reviewKey).toMatch(/^[a-f0-9]{64}$/);

    const items = preview.map(({ chapterId, reviewKey }) => ({
      chapterId,
      reviewKey: reviewKey!,
    }));
    const batchId = randomUUID();
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 2,
        items: [],
      }),
    ).toEqual({ status: "empty" });
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 0,
        items,
      }),
    ).toEqual({ status: "invalid_request" });
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 2,
        items: [items[0], items[0]],
      }),
    ).toEqual({ status: "invalid_request" });
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 2,
        items: [{ ...items[0], reviewKey: "0".repeat(64) }],
      }),
    ).toEqual({ status: "input_changed" });
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: "0".repeat(64),
        concurrency: 2,
        items,
      }),
    ).toEqual({ status: "settings_changed" });
    expect(send).not.toHaveBeenCalled();

    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 2,
        items,
      }),
    ).toEqual({ status: "started" });
    const finished = await until(
      () => batch.read(project.folder, batchId),
      (state) => state.status === "completed",
    );
    expect(finished.items.map(({ status }) => status)).toEqual([
      "completed",
      "completed",
    ]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(finished.items[0]).toMatchObject({
      chapterId: a,
      attempts: 1,
      inputTokens: 20,
      outputTokens: 30,
      model: "test-model",
    });
    expect(batch.preview(project.folder)[0]).toMatchObject({
      hasCandidate: true,
      running: false,
    });
    // 候选仍需人工采用，批量不会改动已采用正文。
    expect(readSectionDraft(project.folder, a).adopted).toBeNull();
    const stored = models.read(project.folder, a);
    expect(stored.latest).toMatchObject({ status: "completed" });
    expect(stored.candidate?.markdown).toContain("正文一");
  } finally {
    project.cleanup();
  }
});

test("并发上限、暂停、继续和取消只影响未完成的小节", async () => {
  const project = await prepareProject();
  try {
    const first = deferred();
    const send = vi
      .fn<typeof completeText>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(reply("正文二"));
    const models = new SectionModelRunner(project.config, send);
    const batch = new SectionBatchRunner(models, project.config);
    const items = batch
      .preview(project.folder)
      .map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      }));
    const batchId = randomUUID();
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items,
      }),
    ).toEqual({ status: "started" });
    expect(send).toHaveBeenCalledTimes(1);

    expect(batch.pause(project.folder, batchId)).toEqual({ status: "ok" });
    first.resolve(reply("正文一"));
    await until(
      () => batch.read(project.folder, batchId),
      (state) => state.items[0].status === "completed",
    );
    expect(batch.read(project.folder, batchId)).toMatchObject({
      status: "paused",
      items: [{ status: "completed" }, { status: "queued" }],
    });
    expect(send).toHaveBeenCalledTimes(1);

    expect(batch.resume(project.folder, batchId)).toEqual({ status: "ok" });
    const finished = await until(
      () => batch.read(project.folder, batchId),
      (state) => state.status === "completed",
    );
    expect(finished.items.map(({ status }) => status)).toEqual([
      "completed",
      "completed",
    ]);
    expect(send).toHaveBeenCalledTimes(2);
    expect(batch.resume(project.folder, batchId)).toEqual({
      status: "not_running",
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
        : Promise.resolve(reply("正文三")),
    );
    const cancelId = randomUUID();
    const cancelItems = batch
      .preview(project.folder)
      .map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      }));
    expect(
      batch.start(project.folder, {
        batchId: cancelId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items: cancelItems,
      }),
    ).toEqual({ status: "started" });
    expect(
      batch.start(project.folder, {
        batchId: randomUUID(),
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items: cancelItems,
      }),
    ).toEqual({ status: "already_running" });
    expect(batch.cancel(project.folder, cancelId)).toEqual({ status: "ok" });
    const cancelled = await until(
      () => batch.read(project.folder, cancelId),
      (state) =>
        state.status === "cancelled" &&
        state.items.every(({ status }) => status !== "running"),
    );
    expect(cancelled.items.map(({ status }) => status)).toEqual([
      "cancelled",
      "cancelled",
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(batch.cancel(project.folder, cancelId)).toEqual({
      status: "not_running",
    });
  } finally {
    project.cleanup();
  }
});

test("失败小节可单独重试，材料或模型配置变化时拒绝重发", async () => {
  const project = await prepareProject();
  try {
    const send = vi
      .fn<typeof completeText>()
      .mockResolvedValueOnce({
        ok: false,
        elapsedMs: 9,
        reason: "network",
      })
      .mockResolvedValue(reply("重试正文"));
    const models = new SectionModelRunner(project.config, send);
    const batch = new SectionBatchRunner(models, project.config);
    const [a, b] = project.chapters;
    const items = batch
      .preview(project.folder)
      .map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      }));
    const batchId = randomUUID();
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items,
      }),
    ).toEqual({ status: "started" });
    const failed = await until(
      () => batch.read(project.folder, batchId),
      (state) => state.status === "completed",
    );
    expect(failed.items[0]).toMatchObject({
      status: "failed",
      failure: { phase: "transport", reason: "network" },
    });
    expect(failed.items[1].status).toBe("completed");
    expect(batch.retry(project.folder, batchId, b)).toEqual({
      status: "not_retryable",
    });

    // 计划变更后，旧批准不再覆盖新材料。
    const plan = project.plans.get(a)!;
    saveSectionWritingPlan(project.folder, a, {
      basisKey: plan.basisKey,
      expectedPlanId: plan.id,
      plan: {
        ...readSectionWritingPlan(project.folder, a).saved!.plan,
        targetWords: 900,
      },
    });
    expect(batch.retry(project.folder, batchId, a)).toEqual({
      status: "input_changed",
    });

    const changed = project.config.save({
      expectedRevision: project.settingsRevision,
      model: {
        baseUrl: "https://model.invalid/v1",
        model: "test-model",
        jsonMode: true,
        timeoutMs: 2000,
      },
    });
    if (changed.status !== "saved") throw new Error("配置应可更新");
    expect(batch.retry(project.folder, batchId, a)).toEqual({
      status: "settings_changed",
    });
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    project.cleanup();
  }
});

test("生成途中依据变化时，未开始的小节不再发送", async () => {
  const project = await prepareProject();
  try {
    const first = deferred();
    const send = vi
      .fn<typeof completeText>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(reply("不应发送"));
    const models = new SectionModelRunner(project.config, send);
    const batch = new SectionBatchRunner(models, project.config);
    const [, b] = project.chapters;
    const items = batch
      .preview(project.folder)
      .map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      }));
    const batchId = randomUUID();
    expect(
      batch.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items,
      }),
    ).toEqual({ status: "started" });

    const plan = project.plans.get(b)!;
    saveSectionWritingPlan(project.folder, b, {
      basisKey: plan.basisKey,
      expectedPlanId: plan.id,
      plan: {
        ...readSectionWritingPlan(project.folder, b).saved!.plan,
        targetWords: 700,
      },
    });
    first.resolve(reply("正文一"));
    const finished = await until(
      () => batch.read(project.folder, batchId),
      (state) => state.status === "completed",
    );
    expect(
      finished.items.map(({ status, reason }) => [status, reason]),
    ).toEqual([
      ["completed", undefined],
      ["blocked", "input_changed"],
    ]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(batch.retry(project.folder, batchId, b)).toEqual({
      status: "input_changed",
    });
  } finally {
    project.cleanup();
  }
});

test("任务中心列出批量摘要，上一进程遗留的运行中批量由列表标记为中断", async () => {
  const project = await prepareProject();
  try {
    const pending = deferred();
    const send = vi
      .fn<typeof completeText>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(reply("列表正文"));
    const models = new SectionModelRunner(project.config, send);
    const before = new SectionBatchRunner(models, project.config);
    expect(before.list(project.folder, project.id)).toEqual([]);

    const items = before
      .preview(project.folder)
      .map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      }));
    const batchId = randomUUID();
    expect(
      before.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items,
      }),
    ).toEqual({ status: "started" });

    const listed = before.list(project.folder, project.id);
    expect(listed).toEqual([
      {
        id: batchId,
        projectId: project.id,
        projectName: "批量写作测试",
        status: "running",
        concurrency: 1,
        model: "test-model",
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        total: 2,
        finished: 0,
        attempts: 1,
      },
    ]);
    // 列表只带摘要，小节明细由任务详情按批量编号读取。
    expect(listed[0]).not.toHaveProperty("items");

    const after = new SectionBatchRunner(models, project.config);
    expect(after.list(project.folder, project.id)[0]).toMatchObject({
      id: batchId,
      status: "interrupted",
      total: 2,
      finished: 1,
      attempts: 1,
    });
    expect(send).toHaveBeenCalledTimes(1);
    pending.resolve(reply("旧进程正文"));
    await new Promise((done) => setTimeout(done, 20));
    expect(after.list(project.folder, project.id)[0]).toMatchObject({
      status: "interrupted",
      finished: 1,
    });
  } finally {
    project.cleanup();
  }
});

test("未迁移到批量表的项目不列出批量任务", async () => {
  const project = await prepareProject();
  try {
    const db = new DatabaseSync(join(project.folder, "project.db"));
    try {
      db.exec(
        "DROP TABLE section_batch_item; DROP TABLE section_batch; PRAGMA user_version=25;",
      );
    } finally {
      db.close();
    }
    const models = new SectionModelRunner(
      project.config,
      vi.fn<typeof completeText>(),
    );
    const batch = new SectionBatchRunner(models, project.config);
    expect(batch.list(project.folder, project.id)).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("重启后未完成的批量标记为中断，可继续排队的小节", async () => {
  const project = await prepareProject();
  try {
    const pending = deferred();
    const send = vi
      .fn<typeof completeText>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(reply("续跑正文"));
    const models = new SectionModelRunner(project.config, send);
    const before = new SectionBatchRunner(models, project.config);
    const items = before
      .preview(project.folder)
      .map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      }));
    const batchId = randomUUID();
    expect(
      before.start(project.folder, {
        batchId,
        settingsRevision: project.settingsRevision,
        concurrency: 1,
        items,
      }),
    ).toEqual({ status: "started" });
    expect(send).toHaveBeenCalledTimes(1);

    const after = new SectionBatchRunner(models, project.config);
    const recovered = after.read(project.folder, batchId);
    expect(recovered).toMatchObject({
      status: "interrupted",
      items: [{ status: "interrupted" }, { status: "queued" }],
    });
    expect(after.resume(project.folder, batchId)).toEqual({ status: "ok" });
    const finished = await until(
      () => after.read(project.folder, batchId),
      (state) => state.status === "completed",
    );
    expect(finished.items.map(({ status }) => status)).toEqual([
      "interrupted",
      "completed",
    ]);
    expect(send).toHaveBeenCalledTimes(2);
    pending.resolve(reply("旧进程正文"));
    await new Promise((done) => setTimeout(done, 20));
    expect(after.read(project.folder, batchId)?.items[0].status).toBe(
      "interrupted",
    );
  } finally {
    project.cleanup();
  }
});
