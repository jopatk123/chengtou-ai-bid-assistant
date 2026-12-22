import JSZip from "jszip";
import {
  freezeDraftExport,
  previewDraftExport,
  renderFrozenDraftExport,
} from "../../apps/desktop/src/main/modules/export/draft-export";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { expect, test, vi } from "vitest";
import type {
  AnalysisConfirmation,
  SaveOutlineDraftRequest,
  SaveSectionPlanRequest,
  StartSectionBatchRequest,
} from "@chengtou/contracts";
import { confirmAnalysis } from "../../apps/desktop/src/main/modules/analysis/analysis-results";
import type { completeText } from "../../apps/desktop/src/main/infra/ai/chat-completions";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";
import { TenderAgent } from "../../apps/desktop/src/main/modules/analysis/report";
import { suggestInitialOutline } from "../../apps/desktop/src/main/modules/outline/initial-outline";
import { SectionBatchRunner } from "../../apps/desktop/src/main/modules/writing/section-batch-runner";
import { SectionModelRunner } from "../../apps/desktop/src/main/modules/writing/section-model-runner";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "../../apps/desktop/src/main/modules/writing/section-plan";
import { delivery } from "../../apps/desktop/src/main/delivery";
import {
  readOutlineDraft,
  saveOutlineDraft,
} from "../../apps/desktop/src/main/modules/outline/outline-draft";
import {
  confirmOutlineSelection,
  readOutlineSelection,
} from "../../apps/desktop/src/main/modules/outline/outline-confirmation";
import { projectInfo } from "../../apps/desktop/src/main/modules/project/project-info";
import { projectOverview } from "../../apps/desktop/src/main/modules/project/project-overview";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "../../apps/desktop/src/main/modules/facts/project-facts";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import { purchaser } from "../../apps/desktop/src/main/modules/analysis/purchaser";
import { responseRequirements } from "../../apps/desktop/src/main/response-requirements";
import { adoptModelSectionCandidate } from "../../apps/desktop/src/main/modules/writing/section-draft";
import { technicalScores } from "../../apps/desktop/src/main/modules/outline/technical-scores";
import {
  executeTechnicalDraft,
  type TechnicalDraftHost,
} from "../../apps/desktop/src/renderer/features/workbench/automation/runTechnicalDraft";
import { delay } from "../../apps/desktop/src/renderer/features/workbench/automation/technical-draft-stop";
import { prepareOutlineBasis } from "./support/outline";
import { reply } from "./support/writing-project";

function outlineReply(
  folder: string,
): Awaited<ReturnType<typeof completeText>> {
  const scores = technicalScores(folder).result?.items ?? [];
  const aliases = scores.map((_, index) => "S" + (index + 1));
  return {
    ok: true,
    content: JSON.stringify({
      chapters: [
        {
          candidate: null,
          title: "技术方案",
          reason: "集中响应技术评分",
          scores: aliases,
          sections: [
            {
              title: "实施安排",
              focus: "说明组织方式和应急处置步骤",
              scores: aliases,
              children: [],
            },
          ],
        },
      ],
    }),
    elapsedMs: 1,
  };
}

function createHost(store: ProjectStore, folder: string) {
  const config = new TextModelSettingsStore(
    join(dirname(folder), "test-config"),
  );
  const empty = config.read();
  if (empty.status !== "empty") throw new Error("配置应从空值开始");
  const saved = config.save({
    expectedRevision: empty.revision,
    model: {
      baseUrl: "https://model.invalid/v1",
      model: "test-model",
      jsonMode: true,
      timeoutMs: 1000,
    },
    apiKey: "development-key",
  });
  if (saved.status !== "saved") throw new Error("测试配置保存失败");

  const outlineSend = vi
    .fn<typeof completeText>()
    .mockImplementation(async () => outlineReply(folder));
  const sectionSend = vi
    .fn<typeof completeText>()
    .mockResolvedValue(reply("本节按已确认计划写实施方案。"));
  const models = new SectionModelRunner(config, sectionSend);
  const batch = new SectionBatchRunner(models, config);
  const tender = new TenderAgent(config);
  const startSectionBatch = vi.fn(
    async (id: string, request: StartSectionBatchRequest) =>
      batch.start(store.projectFolder(id), request),
  );

  const host: TechnicalDraftHost = {
    delay: (_ms, signal) => delay(5, signal),
    createBatchId: () => randomUUID(),
    settings: { readTextModel: async () => config.read() },
    projects: {
      open: async (id) => store.open(id) ?? null,
      projectInfo: async (id) => projectInfo(store.projectFolder(id)),
      technicalScores: async (id) => technicalScores(store.projectFolder(id)),
      projectOverview: async (id) => projectOverview(store.projectFolder(id)),
      responseRequirements: async (id) =>
        responseRequirements(store.projectFolder(id)),
      purchaser: async (id) => purchaser(store.projectFolder(id)),
      delivery: async (id) => delivery(store.projectFolder(id)),
      tenderState: async (id, scope) =>
        tender.state(store.projectFolder(id), scope),
      confirmAnalysis: async (id, confirmation: AnalysisConfirmation) => {
        confirmAnalysis(store.projectFolder(id), confirmation);
      },
      readOutlineSelection: async (id) =>
        readOutlineSelection(store.projectFolder(id), true),
      readOutlineDraft: async (id) => readOutlineDraft(store.projectFolder(id)),
      suggestInitialOutline: async (
        id,
        revision,
        settingsRevision,
        adjustment,
      ) => {
        const selected = config.select(settingsRevision);
        if (selected.status !== "ready")
          throw new Error("文本模型未配置或配置已改变，请刷新。");
        return suggestInitialOutline(
          store.projectFolder(id),
          revision,
          selected.model,
          outlineSend,
          adjustment,
        );
      },
      saveOutlineDraft: async (id, request: SaveOutlineDraftRequest) =>
        saveOutlineDraft(store.projectFolder(id), request),
      confirmOutlineSelection: async (id, reviewKey, workspaceKey) => {
        confirmOutlineSelection(
          store.projectFolder(id),
          reviewKey,
          workspaceKey,
        );
      },
      readServicePeriod: async (id) =>
        readServicePeriod(store.projectFolder(id)),
      confirmServicePeriod: async (id, reviewKey) => {
        confirmServicePeriod(store.projectFolder(id), reviewKey);
      },
      readSectionBatchPreview: async (id) =>
        batch.preview(store.projectFolder(id)),
      readSectionPlan: async (id, chapterId) =>
        readSectionWritingPlan(store.projectFolder(id), chapterId),
      saveSectionPlan: async (id, chapterId, request: SaveSectionPlanRequest) =>
        saveSectionWritingPlan(store.projectFolder(id), chapterId, request),
      readSectionBatch: async (id, batchId) =>
        batch.read(store.projectFolder(id), batchId),
      startSectionBatch,
      cancelSectionBatch: async (id, batchId) =>
        batch.cancel(store.projectFolder(id), batchId),
      adoptSectionModel: async (id, chapterId, request) =>
        adoptModelSectionCandidate(store.projectFolder(id), chapterId, request),
    },
  };

  return { host, config, batch, outlineSend, sectionSend, startSectionBatch };
}

test("无目录时自动制作能确认目录和服务期限，并接到正文批量发送边界", async () => {
  const basis = await prepareOutlineBasis();
  try {
    expect(readOutlineDraft(basis.folder)).toBeNull();
    expect(readOutlineSelection(basis.folder).confirmation).toBeNull();
    expect(readServicePeriod(basis.folder).confirmation).toBeNull();

    const { host, config, batch, outlineSend, sectionSend, startSectionBatch } =
      createHost(basis.store, basis.folder);
    const report = vi.fn();
    await executeTechnicalDraft(
      host,
      basis.id,
      new AbortController().signal,
      report,
    );

    const outline = readOutlineSelection(basis.folder, true);
    expect(outline.confirmation).not.toBeNull();
    expect(outline.needsReview).toBe(false);
    expect(outline.workspace?.chapters.length).toBeGreaterThan(0);
    expect(outline.review?.blockingScoreIds ?? []).toEqual([]);

    const period = readServicePeriod(basis.folder);
    expect(period.confirmation).not.toBeNull();
    expect(period.needsReview).toBe(false);
    expect(period.review.status).toBe("ready");

    const settings = config.read();
    const started = startSectionBatch.mock.calls[0]?.[1];
    expect(settings.status).toBe("ready");
    expect(outlineSend).toHaveBeenCalledOnce();
    expect(startSectionBatch).toHaveBeenCalledOnce();
    expect(started).toBeDefined();
    if (settings.status !== "ready" || !started)
      throw new Error("文本模型与批量发送应已就绪");
    expect(started.settingsRevision).toBe(settings.revision);
    expect(started.items.length).toBeGreaterThan(0);
    expect(
      started.items.every((item) => /^[a-f0-9]{64}$/.test(item.reviewKey)),
    ).toBe(true);
    expect(sectionSend).toHaveBeenCalled();

    const preview = batch.preview(basis.folder);
    expect(preview.length).toBe(started.items.length);
    expect(preview.some((item) => item.hasCandidate || item.hasBody)).toBe(
      true,
    );
    const messages = report.mock.calls.flat().map(String);
    expect(messages).toEqual(
      expect.arrayContaining(["已确认目录。", "已确认服务期限。"]),
    );
    expect(messages.some((message) => message.includes("正在发送"))).toBe(true);
    expect(preview.every((item) => !item.hasBody && item.hasCandidate)).toBe(
      true,
    );
    expect(messages.at(-1)).toContain("节未采用");
  } finally {
    basis.cleanup();
  }
});

test("合格候选自动采用，草稿可渲染为 Word，重试不重新发送", async () => {
  const basis = await prepareOutlineBasis();
  try {
    const { host, sectionSend, outlineSend } = createHost(
      basis.store,
      basis.folder,
    );
    const authorized = await host.settings.readTextModel();
    if (authorized.status !== "ready") throw new Error("缺少测试模型配置");
    host.authorizedRevision = authorized.revision;
    const content = JSON.stringify({
      format: "markdown",
      body: "巡检人员按计划逐点核查设备状态，记录异常并跟踪处理结果。".repeat(
        30,
      ),
      citationIds: [
        "source-1",
        ...(technicalScores(basis.folder).result?.items ?? []).map(
          (_, i) => "source-" + (i + 2),
        ),
      ],
      factIds: [],
    });
    sectionSend.mockResolvedValue({ ok: true, content, elapsedMs: 1 });
    const run = () =>
      executeTechnicalDraft(
        host,
        basis.id,
        new AbortController().signal,
        vi.fn(),
      );
    await run();
    const items = await host.projects.readSectionBatchPreview(basis.id);
    expect(items.map((i) => i.reviewReasons)).toEqual([[]]);
    expect(items[0].hasBody).toBe(true);
    await run();
    expect(sectionSend).toHaveBeenCalledOnce();
    expect(outlineSend).toHaveBeenCalledOnce();
    const review = previewDraftExport(basis.folder);
    if (review.status !== "ready") throw new Error(review.status);
    const frozen = freezeDraftExport(basis.folder, review.reviewKey);
    const bytes = await renderFrozenDraftExport(basis.folder, frozen.id);
    const doc = await JSZip.loadAsync(bytes);
    const xml = await doc.file("word/document.xml")!.async("string");
    expect(xml).toContain("实施安排");
    expect(xml).toContain("巡检人员按计划逐点核查设备状态");
  } finally {
    basis.cleanup();
  }
});
