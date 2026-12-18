import { afterEach, expect, test, vi } from "vitest";
import type {
  AdoptedSectionDraft,
  OutlineDraft,
  OutlineDraftChapter,
  OutlineSelectionState,
  ProjectSummary,
  SavedSectionPlan,
  SectionBatchCandidate,
  SectionBatchState,
  SectionDraftCandidate,
  SectionPlanInput,
  TenderFinding,
  TextModelSettings,
  WorkMode,
} from "@chengtou/contracts";
import {
  executeTechnicalDraft,
  runTechnicalDraft,
  TechnicalDraftBlockedError,
  TechnicalDraftCancelledError,
} from "../../../apps/desktop/src/renderer/features/workbench/automation/runTechnicalDraft";
import type { TechnicalDraftHost } from "../../../apps/desktop/src/renderer/features/workbench/automation/technical-draft-host";

const source = {
  fileId: "a",
  generation: 1,
  ordinal: 1,
  label: "采购文件",
  block: { kind: "paragraph" as const, text: "一年", ordinal: 1 },
};

const plan: SectionPlanInput = {
  focus: "实施",
  targetWords: 800,
  knowledgeIds: [],
  wantsTable: false,
  wantsImage: false,
  figureMethods: [],
  figureQuota: 0,
};

const chapter: OutlineDraftChapter = {
  id: "ch1",
  title: "实施方案",
  contentMode: "ai",
  attribute: "technical",
  sections: [{ title: "总体", children: [] }],
};

const savedAt = "2026-01-01T00:00:00.000Z";

function factSource(): SectionDraftCandidate["source"] {
  return {
    fileId: source.fileId,
    generation: source.generation,
    ordinal: source.ordinal,
    label: source.label,
  };
}

function textModel(
  revision = "settings",
): Extract<TextModelSettings, { status: "ready" }> {
  return {
    status: "ready",
    revision,
    recovered: false,
    model: {
      baseUrl: "http://localhost",
      model: "demo",
      jsonMode: true,
      timeoutMs: 1000,
    },
  };
}

function outlineDraft(
  chapters: OutlineDraftChapter[] = [chapter],
  version = 1,
): OutlineDraft {
  return {
    scopeVersion: 1,
    analysisConfirmedAt: savedAt,
    analysisRevision: "rev1",
    version,
    chapters,
    savedAt,
    needsReview: false,
  };
}

function savedPlan(): SavedSectionPlan {
  return {
    id: "plan1",
    parentId: null,
    basisKey: "bk",
    savedAt,
    plan,
  };
}

function adoptedDraft(): AdoptedSectionDraft {
  const modelCandidate: SectionDraftCandidate = {
    id: "cand1",
    chapterId: "c1",
    chapterTitle: "实施",
    outlineConfirmationId: "oc1",
    factConfirmationId: "sp1",
    paragraphs: ["一年"],
    source: factSource(),
    createdAt: savedAt,
    origin: "local_service_period",
  };
  return {
    id: "body1",
    adoptedAt: savedAt,
    candidate: modelCandidate,
    body: {
      id: "body1",
      origin: "local_service_period",
      paragraphs: modelCandidate.paragraphs,
      savedAt,
    },
  };
}

function confirmedOutline(): NonNullable<
  OutlineSelectionState["confirmation"]
> {
  return {
    id: "oc1",
    confirmedAt: savedAt,
    snapshot: {
      scopeVersion: 1,
      analysisRevision: "rev1",
      chapters: [chapter],
      coverage: [],
    },
  };
}

function project(mode: WorkMode = "technical"): ProjectSummary {
  return {
    id: "p",
    name: "测试项目",
    tenderNo: "T-1",
    purchaser: "采购人",
    mode,
    steps: { import: "completed", analysis: "awaiting_confirmation" },
    lastStep: "analysis",
    archived: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function candidate(
  patch: Partial<SectionBatchCandidate> = {},
): SectionBatchCandidate {
  return {
    chapterId: "c1",
    title: "实施",
    number: "1",
    hasBody: false,
    running: false,
    hasCandidate: false,
    status: "ready",
    reviewKey: "rk",
    reviewReasons: [],
    ...patch,
  };
}

function batch(status: SectionBatchState["status"]): SectionBatchState {
  return {
    id: "batch-1",
    status,
    concurrency: 2,
    settingsRevision: "settings",
    model: "demo",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    items: [
      {
        chapterId: "c1",
        number: "1",
        title: "实施",
        status: status === "completed" ? "completed" : "running",
        attempts: 1,
      },
    ],
  };
}

function found(scope = 1) {
  return { version: 1, scopeVersion: scope, fields: [] };
}

function clauses(scope = 1, error?: string) {
  return { version: 1, scopeVersion: scope, clauses: [], error };
}

function scores(scope = 1) {
  return {
    version: 1,
    scopeVersion: scope,
    items: [],
    rules: [],
    sources: {},
  };
}

type Ctx = {
  mode: WorkMode;
  lockedVersion: number | null;
  overviewError?: string;
  deliveryFields: { label: "服务期限" | "服务期"; value: string }[];
  confirmedAt?: string;
  analysisRevision?: string;
  tenderProgress: string | null;
  findings: TenderFinding[];
  outlineChapters: OutlineDraftChapter[];
  outlineKey: string;
  outlineVersion: number;
  staleSections: boolean;
  blockingScoreIds: string[];
  outlineNeedsReview: boolean;
  outlineConfirmation: OutlineSelectionState["confirmation"];
  draftNeedsReview: boolean;
  period:
    "ready" | "confirmed" | "ambiguous" | "not_found" | "outline_required";
  existingBatch: SectionBatchState | null;
  started: boolean;
  preview: SectionBatchCandidate[];
  planSaved: boolean;
  modelReady: boolean;
};

function readyToWrite(): Partial<Ctx> {
  return {
    confirmedAt: savedAt,
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
    outlineConfirmation: confirmedOutline(),
    period: "confirmed",
  };
}

function createHost(patch: Partial<Ctx> = {}) {
  const ctx: Ctx = {
    mode: "technical",
    lockedVersion: 1,
    deliveryFields: [],
    tenderProgress: null,
    findings: [],
    outlineChapters: [],
    outlineKey: "wk0",
    outlineVersion: 0,
    staleSections: false,
    blockingScoreIds: [],
    outlineNeedsReview: false,
    outlineConfirmation: null,
    draftNeedsReview: false,
    period: "ready",
    existingBatch: null,
    started: false,
    preview: [
      candidate({
        status: "blocked",
        reason: "plan_required",
        reviewKey: undefined,
      }),
    ],
    planSaved: false,
    modelReady: true,
    ...patch,
  };
  const calls = {
    confirmAnalysis: vi.fn(async () => {
      ctx.confirmedAt = "2026-01-01T00:00:00.000Z";
      ctx.analysisRevision = "rev1";
    }),
    suggestInitialOutline: vi.fn(async () => ({
      chapters: [
        {
          chapter,
          reason: "响应技术评分",
          scores: [{ id: "s1", name: "方案", points: 10 }],
          added: false,
        },
      ],
      excluded: [],
    })),
    saveOutlineDraft: vi.fn(async () => {
      ctx.outlineChapters = [chapter];
      ctx.outlineVersion = 1;
      ctx.outlineKey = "wk1";
      ctx.blockingScoreIds = [];
      return {
        status: "saved" as const,
        draft: outlineDraft(),
      };
    }),
    confirmOutlineSelection: vi.fn(async () => {
      ctx.outlineConfirmation = {
        id: "oc1",
        confirmedAt: "2026-01-01T00:00:00.000Z",
        snapshot: {
          scopeVersion: 1,
          analysisRevision: "rev1",
          chapters: [chapter],
          coverage: [],
        },
      };
      ctx.outlineNeedsReview = false;
      ctx.staleSections = false;
    }),
    confirmServicePeriod: vi.fn(async () => {
      ctx.period = "confirmed";
    }),
    saveSectionPlan: vi.fn(async () => {
      ctx.planSaved = true;
      ctx.preview = [candidate()];
      return savedPlan();
    }),
    startSectionBatch: vi.fn(async () => {
      ctx.started = true;
      ctx.preview = [
        candidate({ hasCandidate: true, currentCandidateId: "cand1" }),
      ];
      return { status: "started" as const };
    }),
    cancelSectionBatch: vi.fn(async () => ({ status: "ok" as const })),
    adoptSectionModel: vi.fn(async () => {
      ctx.preview = [candidate({ hasBody: true, hasCandidate: true })];
      return adoptedDraft();
    }),
  };
  function selection(): OutlineSelectionState {
    const chapters = ctx.outlineChapters;
    return {
      workspace: {
        key: ctx.outlineKey,
        version: ctx.outlineVersion,
        chapters,
        staleSections: ctx.staleSections,
      },
      review: chapters.length
        ? {
            scopeVersion: 1,
            analysisRevision: ctx.analysisRevision ?? "rev1",
            chapters,
            coverage: [],
            reviewKey: "a".repeat(64),
            blockingScoreIds: ctx.blockingScoreIds,
          }
        : null,
      confirmation: ctx.outlineConfirmation,
      needsReview: ctx.outlineNeedsReview,
    };
  }
  const host: TechnicalDraftHost = {
    delay: async () => undefined,
    createBatchId: () => "batch-1",
    settings: {
      readTextModel: vi.fn(async () =>
        ctx.modelReady
          ? textModel()
          : { status: "empty" as const, revision: "settings" },
      ),
    },
    projects: {
      open: vi.fn(async () => project(ctx.mode)),
      projectInfo: vi.fn(async () => ({
        lockedVersion: ctx.lockedVersion,
        result: ctx.lockedVersion ? found(ctx.lockedVersion) : null,
      })),
      technicalScores: vi.fn(async () => ({
        lockedVersion: ctx.lockedVersion,
        confirmedAt: ctx.confirmedAt,
        analysisRevision: ctx.analysisRevision,
        result: ctx.lockedVersion ? scores(ctx.lockedVersion) : null,
      })),
      projectOverview: vi.fn(async () => ({
        lockedVersion: ctx.lockedVersion,
        result: ctx.lockedVersion
          ? clauses(ctx.lockedVersion, ctx.overviewError)
          : null,
      })),
      responseRequirements: vi.fn(async () => ({
        lockedVersion: ctx.lockedVersion,
        result: ctx.lockedVersion ? clauses(ctx.lockedVersion) : null,
      })),
      purchaser: vi.fn(async () => ({
        lockedVersion: ctx.lockedVersion,
        result: ctx.lockedVersion ? found(ctx.lockedVersion) : null,
      })),
      delivery: vi.fn(async () => ({
        lockedVersion: ctx.lockedVersion,
        result: ctx.lockedVersion
          ? {
              ...found(ctx.lockedVersion),
              fields: ctx.deliveryFields.map((field) => ({
                ...field,
                source,
              })),
            }
          : null,
      })),
      tenderState: vi.fn(async () => ({
        report: ctx.findings.length
          ? {
              id: "t1",
              scope: 1,
              model: "demo",
              createdAt: "2026-01-01T00:00:00.000Z",
              calls: 1,
              reused: 0,
              excluded: 0,
              rejected: 0,
              segments: 1,
              warnings: [],
              findings: ctx.findings,
            }
          : null,
        progress: ctx.tenderProgress,
      })),
      confirmAnalysis: calls.confirmAnalysis,
      readOutlineSelection: vi.fn(async () => selection()),
      readOutlineDraft: vi.fn(async () =>
        ctx.outlineChapters.length || ctx.draftNeedsReview
          ? {
              scopeVersion: 1,
              analysisConfirmedAt: "2026-01-01T00:00:00.000Z",
              analysisRevision: ctx.draftNeedsReview ? "old" : "rev1",
              version: ctx.outlineVersion,
              chapters: ctx.outlineChapters,
              savedAt: "2026-01-01T00:00:00.000Z",
              needsReview: ctx.draftNeedsReview,
            }
          : null,
      ),
      suggestInitialOutline: calls.suggestInitialOutline,
      saveOutlineDraft: calls.saveOutlineDraft,
      confirmOutlineSelection: calls.confirmOutlineSelection,
      readServicePeriod: vi.fn(async () => {
        if (ctx.period === "confirmed")
          return {
            review: {
              status: "ready" as const,
              reviewKey: "period",
              fact: {
                key: "service_period" as const,
                scopeVersion: 1,
                analysisResultVersion: 1,
                value: "一年",
                source,
              },
            },
            confirmation: {
              id: "sp1",
              confirmedAt: "2026-01-01T00:00:00.000Z",
              fact: {
                key: "service_period" as const,
                scopeVersion: 1,
                analysisResultVersion: 1,
                value: "一年",
                source,
              },
            },
            needsReview: false,
          };
        if (ctx.period === "ambiguous")
          return {
            review: {
              status: "ambiguous" as const,
              candidates: [
                {
                  key: "service_period" as const,
                  scopeVersion: 1,
                  analysisResultVersion: 1,
                  value: "一年",
                  source,
                  reviewKey: "p1",
                },
                {
                  key: "service_period" as const,
                  scopeVersion: 1,
                  analysisResultVersion: 1,
                  value: "两年",
                  source,
                  reviewKey: "p2",
                },
              ],
            },
            confirmation: null,
            needsReview: false,
          };
        if (ctx.period === "not_found")
          return {
            review: { status: "not_found" as const },
            confirmation: null,
            needsReview: false,
          };
        if (ctx.period === "outline_required")
          return {
            review: { status: "outline_required" as const },
            confirmation: null,
            needsReview: false,
          };
        return {
          review: {
            status: "ready" as const,
            reviewKey: "period",
            fact: {
              key: "service_period" as const,
              scopeVersion: 1,
              analysisResultVersion: 1,
              value: "一年",
              source,
            },
          },
          confirmation: null,
          needsReview: false,
        };
      }),
      confirmServicePeriod: calls.confirmServicePeriod,
      readSectionBatchPreview: vi.fn(async () => {
        if (ctx.planSaved && ctx.preview[0]?.reason === "plan_required")
          ctx.preview = [candidate()];
        return ctx.preview;
      }),
      readSectionPlan: vi.fn(async () => ({
        review: { status: "ready" as const, basisKey: "bk", suggestion: plan },
        saved: null,
        needsReview: false,
      })),
      saveSectionPlan: calls.saveSectionPlan,
      readSectionBatch: vi.fn(async () => {
        if (ctx.started) return batch("completed");
        return ctx.existingBatch;
      }),
      startSectionBatch: calls.startSectionBatch,
      cancelSectionBatch: calls.cancelSectionBatch,
      adoptSectionModel: calls.adoptSectionModel,
    },
  };
  return { host, ctx, calls };
}

async function run(
  host: TechnicalDraftHost,
  signal = new AbortController().signal,
) {
  const report = vi.fn();
  await executeTechnicalDraft(host, "p", signal, report);
  return report;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("已完成项目重试会跳过解析、目录、期限和已有正文", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
    outlineConfirmation: {
      id: "oc1",
      confirmedAt: "2026-01-01T00:00:00.000Z",
      snapshot: {
        scopeVersion: 1,
        analysisRevision: "rev1",
        chapters: [chapter],
        coverage: [],
      },
    },
    period: "confirmed",
    preview: [candidate({ hasBody: true, hasCandidate: true })],
  });
  const report = await run(host);
  expect(calls.confirmAnalysis).not.toHaveBeenCalled();
  expect(calls.suggestInitialOutline).not.toHaveBeenCalled();
  expect(calls.confirmOutlineSelection).not.toHaveBeenCalled();
  expect(calls.confirmServicePeriod).not.toHaveBeenCalled();
  expect(calls.startSectionBatch).not.toHaveBeenCalled();
  expect(calls.adoptSectionModel).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledWith(
    expect.stringContaining("技术草稿自动制作完成"),
  );
});

test("满足条件时确认解析、生成目录、补默认计划、批量生成并只安全采用", async () => {
  const { host, calls } = createHost();
  const report = await run(host);
  expect(calls.confirmAnalysis).toHaveBeenCalledOnce();
  expect(calls.suggestInitialOutline).toHaveBeenCalledOnce();
  expect(calls.saveOutlineDraft).toHaveBeenCalledOnce();
  expect(calls.confirmOutlineSelection).toHaveBeenCalledOnce();
  expect(calls.confirmServicePeriod).toHaveBeenCalledOnce();
  expect(calls.saveSectionPlan).toHaveBeenCalledOnce();
  expect(calls.startSectionBatch).toHaveBeenCalledOnce();
  expect(calls.adoptSectionModel).toHaveBeenCalledWith("p", "c1", {
    candidateId: "cand1",
    expectedBodyId: null,
  });
  expect(report.mock.calls.flat()).toEqual(
    expect.arrayContaining([
      "已确认招标解析。",
      "已确认目录。",
      "已确认服务期限。",
      "已安全采用 1 节。",
      "技术草稿自动制作完成。请抽查目录、服务期限和正文后再导出。",
    ]),
  );
});

test("runTechnicalDraft 调用正式版 preload，不操作 DOM", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
    outlineConfirmation: {
      id: "oc1",
      confirmedAt: "2026-01-01T00:00:00.000Z",
      snapshot: {
        scopeVersion: 1,
        analysisRevision: "rev1",
        chapters: [chapter],
        coverage: [],
      },
    },
    period: "confirmed",
    preview: [candidate({ hasBody: true })],
  });
  vi.stubGlobal("window", {
    projects: host.projects,
    settings: host.settings,
  });
  await runTechnicalDraft("p", new AbortController().signal, vi.fn());
  expect(calls.confirmAnalysis).not.toHaveBeenCalled();
  expect(host.projects.open).toHaveBeenCalledWith("p");
});

test("未锁定范围时给出可执行提示", async () => {
  const { host } = createHost({ lockedVersion: null });
  await expect(run(host)).rejects.toThrow(TechnicalDraftBlockedError);
  await expect(run(host)).rejects.toThrow("请先锁定投标范围");
});

test("独立商务标不能制作技术草稿", async () => {
  const { host } = createHost({ mode: "business" });
  await expect(run(host)).rejects.toThrow("独立商务标");
});

test("解析未完成时不确认", async () => {
  const { host, calls } = createHost({ lockedVersion: 1 });
  host.projects.projectOverview = vi.fn(async () => ({
    lockedVersion: 1,
    result: null,
  }));
  await expect(run(host)).rejects.toThrow("请先完成六项本地解析");
  expect(calls.confirmAnalysis).not.toHaveBeenCalled();
});

test("未找到明确原文时要求人工决定，不自动确认未提及", async () => {
  const { host, calls } = createHost({
    overviewError: "未提取到明确标注的项目概述，请核对原文。",
  });
  await expect(run(host)).rejects.toThrow("确认未提及");
  expect(calls.confirmAnalysis).not.toHaveBeenCalled();
});

test("解析字段冲突时不强制确认", async () => {
  const { host, calls } = createHost({
    deliveryFields: [
      { label: "服务期限", value: "一年" },
      { label: "服务期", value: "两年" },
    ],
  });
  await expect(run(host)).rejects.toThrow("服务期限有 2 种表述");
  expect(calls.confirmAnalysis).not.toHaveBeenCalled();
});

test("智能解析内容冲突或风险待核对不能绕过", async () => {
  const finding: TenderFinding = {
    ...source,
    group: "否决风险",
    label: "资质",
    quote: "必须具备",
    action: "核对",
    location: "第 1 页",
    status: "待核对",
  };
  const { host, calls } = createHost({ findings: [finding] });
  await expect(run(host)).rejects.toThrow("风险或疑点");
  expect(calls.confirmAnalysis).not.toHaveBeenCalled();
});

test("已有目录草稿不覆盖，无阻断时只确认", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
  });
  await run(host);
  expect(calls.suggestInitialOutline).not.toHaveBeenCalled();
  expect(calls.confirmOutlineSelection).toHaveBeenCalledOnce();
});

test("已有目录且评分未覆盖时停止并提示人工处理", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
    blockingScoreIds: ["s1"],
  });
  await expect(run(host)).rejects.toThrow("技术评分未覆盖");
  expect(calls.suggestInitialOutline).not.toHaveBeenCalled();
  expect(calls.confirmOutlineSelection).not.toHaveBeenCalled();
});

test("过期目录草稿不覆盖", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
    draftNeedsReview: true,
  });
  await expect(run(host)).rejects.toThrow("已过期");
  expect(calls.saveOutlineDraft).not.toHaveBeenCalled();
});

test("服务期限多种表述需要人工决定", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
    outlineConfirmation: {
      id: "oc1",
      confirmedAt: "2026-01-01T00:00:00.000Z",
      snapshot: {
        scopeVersion: 1,
        analysisRevision: "rev1",
        chapters: [chapter],
        coverage: [],
      },
    },
    period: "ambiguous",
  });
  await expect(run(host)).rejects.toThrow("服务期限存在多种表述");
  expect(calls.confirmServicePeriod).not.toHaveBeenCalled();
});

test("已有未结束批量时不抢跑", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
    outlineConfirmation: {
      id: "oc1",
      confirmedAt: "2026-01-01T00:00:00.000Z",
      snapshot: {
        scopeVersion: 1,
        analysisRevision: "rev1",
        chapters: [chapter],
        coverage: [],
      },
    },
    period: "confirmed",
    existingBatch: batch("running"),
  });
  await expect(run(host)).rejects.toThrow("已有未结束的批量");
  expect(calls.startSectionBatch).not.toHaveBeenCalled();
});

test("安全采用跳过已有正文和含待审原因的候选", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    outlineChapters: [chapter],
    outlineVersion: 1,
    outlineConfirmation: {
      id: "oc1",
      confirmedAt: "2026-01-01T00:00:00.000Z",
      snapshot: {
        scopeVersion: 1,
        analysisRevision: "rev1",
        chapters: [chapter],
        coverage: [],
      },
    },
    period: "confirmed",
    preview: [
      candidate({ hasBody: true, currentCandidateId: "old" }),
      candidate({
        chapterId: "c2",
        title: "待审",
        hasCandidate: true,
        currentCandidateId: "v",
        reviewReasons: ["待填"],
      }),
    ],
  });
  const report = await run(host);
  expect(calls.startSectionBatch).not.toHaveBeenCalled();
  expect(calls.adoptSectionModel).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledWith(expect.stringContaining("已有正文"));
  expect(report).toHaveBeenCalledWith(
    expect.stringContaining("未达安全采用条件"),
  );
});

test("授权取消时停止并取消己方批量", async () => {
  const controller = new AbortController();
  const { host, calls } = createHost();
  host.delay = async () => {
    controller.abort();
    throw new TechnicalDraftCancelledError();
  };
  host.projects.readSectionBatch = vi.fn(async () => {
    if (calls.startSectionBatch.mock.calls.length) return batch("running");
    return null;
  });
  await expect(run(host, controller.signal)).rejects.toBeInstanceOf(
    TechnicalDraftCancelledError,
  );
  expect(calls.cancelSectionBatch).toHaveBeenCalledWith("p", "batch-1");
});

test("发送前取消时不启动批量", async () => {
  const controller = new AbortController();
  const { host, calls } = createHost(readyToWrite());
  host.settings.readTextModel = vi.fn(async () => {
    controller.abort();
    return textModel();
  });
  await expect(run(host, controller.signal)).rejects.toBeInstanceOf(
    TechnicalDraftCancelledError,
  );
  expect(calls.startSectionBatch).not.toHaveBeenCalled();
  expect(calls.cancelSectionBatch).not.toHaveBeenCalled();
});

test("授权模型 revision 与当前不一致时不生成目录", async () => {
  const { host, calls } = createHost();
  host.authorizedRevision = "old-settings";
  await expect(run(host)).rejects.toThrow("模型配置已变化");
  expect(calls.suggestInitialOutline).not.toHaveBeenCalled();
  expect(calls.startSectionBatch).not.toHaveBeenCalled();
});

test("授权模型 revision 与当前不一致时不发送批量", async () => {
  const { host, calls } = createHost(readyToWrite());
  host.authorizedRevision = "old-settings";
  await expect(run(host)).rejects.toThrow("模型配置已变化");
  expect(calls.saveSectionPlan).not.toHaveBeenCalled();
  expect(calls.startSectionBatch).not.toHaveBeenCalled();
});

test("未配置文本模型时不能生成目录", async () => {
  const { host, calls } = createHost({
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
    modelReady: false,
  });
  await expect(run(host)).rejects.toThrow("请先在设置中保存文本模型");
  expect(calls.suggestInitialOutline).not.toHaveBeenCalled();
});
