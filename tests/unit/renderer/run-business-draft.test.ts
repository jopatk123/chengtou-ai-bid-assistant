import { afterEach, expect, test, vi } from "vitest";
import type {
  BusinessFieldValue,
  BusinessFillMaterialReview,
  BusinessFillRun,
  BusinessFillState,
  ProjectSummary,
  RunBusinessFillResult,
  TextModelSettings,
  WorkMode,
} from "@chengtou/contracts";
import {
  executeBusinessDraft,
  runBusinessDraft,
  TechnicalDraftBlockedError,
  TechnicalDraftCancelledError,
  type BusinessDraftHost,
} from "../../../apps/desktop/src/renderer/features/workbench/automation/runBusinessDraft";

const savedAt = "2026-01-01T00:00:00.000Z";
const reviewKey = "b".repeat(64);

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

function project(mode: WorkMode = "full"): ProjectSummary {
  return {
    id: "p",
    name: "测试项目",
    tenderNo: "T-1",
    purchaser: "采购人",
    mode,
    steps: {
      import: "completed",
      analysis: "completed",
      template: "completed",
    },
    lastStep: "template",
    archived: false,
    updatedAt: savedAt,
  };
}

function field(patch: Partial<BusinessFieldValue> = {}): BusinessFieldValue {
  return {
    fieldId: "f-ai",
    name: "投标人名称",
    chapterId: "c1",
    status: "pending",
    fillBy: "ai",
    kind: "text",
    signature: false,
    required: true,
    ...patch,
  };
}

function runRecord(patch: Partial<BusinessFillRun> = {}): BusinessFillRun {
  return {
    id: "run-1",
    status: "completed",
    startedAt: savedAt,
    finishedAt: savedAt,
    model: "demo",
    applied: 1,
    ...patch,
  };
}

function fillState(patch: Partial<BusinessFillState> = {}): BusinessFillState {
  const values = patch.values ?? [];
  return {
    confirmed: true,
    authorityResolved: 0,
    chapters: [
      {
        id: "c1",
        title: "资格",
        total: values.length,
        filled: 0,
        pending: values.length,
        na: 0,
      },
    ],
    values,
    manual: [],
    reviewFieldIds: [],
    stats: {
      total: values.length,
      filled: values.filter((item) => item.status === "filled").length,
      unresolved: 0,
      na: 0,
    },
    latest: null,
    reviewKey,
    suggestions: "none",
    ...patch,
  };
}

function readyMaterial(
  fields = 1,
): Extract<BusinessFillMaterialReview, { status: "ready" }> {
  return {
    status: "ready",
    reviewKey,
    materialBytes: 120,
    data: {
      version: "business-fill-material:v1",
      chapters: [{ id: "c1", title: "资格" }],
      fields: Array.from({ length: fields }, (_, index) => ({
        id: "f-ai" + index,
        chapterId: "c1",
        name: "投标人名称",
        context: "",
      })),
      authorities: [],
    },
  };
}

type Ctx = {
  mode: WorkMode;
  templateStep: ProjectSummary["steps"]["template"];
  confirmed: boolean;
  fill: BusinessFillState;
  material: BusinessFillMaterialReview;
  modelReady: boolean;
  settingsRevision: string;
  fillResult: RunBusinessFillResult;
};

function createHost(patch: Partial<Ctx> = {}) {
  const values = [
    field({
      fieldId: "f-auth",
      name: "项目编号",
      status: "filled",
      source: "tender",
    }),
    field({ fieldId: "f-ai", name: "投标人名称" }),
    field({
      fieldId: "f-user",
      name: "联系人",
      fillBy: "manual",
      source: "user",
      status: "filled",
      value: "人工值",
    }),
    field({
      fieldId: "f-price",
      name: "投标总价",
      status: "pending",
    }),
    field({
      fieldId: "f-sign",
      name: "法定代表人签字",
      signature: true,
      fillBy: "manual",
    }),
  ];
  const ctx: Ctx = {
    mode: "full",
    templateStep: "completed",
    confirmed: true,
    fill: fillState({
      confirmed: true,
      authorityResolved: 1,
      values,
      manual: [
        {
          fieldId: "f-ai",
          name: "投标人名称",
          chapterId: "c1",
          reason: "待 AI 出候选或人工核对",
        },
        {
          fieldId: "f-price",
          name: "投标总价",
          chapterId: "c1",
          reason: "请在报价区确认总价，分项和特殊单位请逐项核对。",
        },
        {
          fieldId: "f-sign",
          name: "法定代表人签字",
          chapterId: "c1",
          reason: "签章位，需人工在原位盖章或签字",
        },
      ],
      stats: { total: values.length, filled: 2, unresolved: 0, na: 0 },
    }),
    material: readyMaterial(),
    modelReady: true,
    settingsRevision: "settings",
    fillResult: { status: "stored", run: runRecord() },
    ...patch,
  };
  if (patch.confirmed === false)
    ctx.fill = fillState({
      ...ctx.fill,
      confirmed: false,
      values: ctx.fill.values,
    });
  const calls = {
    resolveBusinessAuthorities: vi.fn(async () => {
      ctx.fill = {
        ...ctx.fill,
        authorityResolved: Math.max(ctx.fill.authorityResolved, 1),
      };
      return ctx.fill;
    }),
    readBusinessFillMaterial: vi.fn(async () => ctx.material),
    runBusinessFill: vi.fn(async () => {
      if (ctx.fillResult.status === "stored") {
        ctx.fill = {
          ...ctx.fill,
          latest: ctx.fillResult.run,
          suggestions: "current",
          values: ctx.fill.values.map((item) =>
            item.fieldId === "f-ai"
              ? {
                  ...item,
                  status: "filled" as const,
                  source: "ai" as const,
                  value: "候选",
                }
              : item,
          ),
          manual: ctx.fill.manual.filter((item) => item.fieldId !== "f-ai"),
        };
      }
      return ctx.fillResult;
    }),
    cancelBusinessFill: vi.fn(async () => true),
    readTextModel: vi.fn(async () =>
      ctx.modelReady
        ? textModel(ctx.settingsRevision)
        : { status: "empty" as const, revision: ctx.settingsRevision },
    ),
  };
  const host: BusinessDraftHost = {
    delay: async () => undefined,
    createRunId: () => "run-1",
    settings: { readTextModel: calls.readTextModel },
    projects: {
      open: vi.fn(async () => ({
        ...project(ctx.mode),
        steps: { ...project(ctx.mode).steps, template: ctx.templateStep },
      })),
      readBusinessFill: vi.fn(async () => ctx.fill),
      resolveBusinessAuthorities: calls.resolveBusinessAuthorities,
      readBusinessFillMaterial: calls.readBusinessFillMaterial,
      runBusinessFill: calls.runBusinessFill,
      cancelBusinessFill: calls.cancelBusinessFill,
    },
  };
  return { host, ctx, calls };
}

async function run(
  host: BusinessDraftHost,
  signal = new AbortController().signal,
) {
  const report = vi.fn();
  const summary = await executeBusinessDraft(host, "p", signal, report);
  return { summary, report };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test("完整投标已确认模板无授权时只做本地取值", async () => {
  const { host, calls } = createHost();
  const { summary, report } = await run(host);
  expect(calls.resolveBusinessAuthorities).toHaveBeenCalledWith("p");
  expect(calls.readTextModel).not.toHaveBeenCalled();
  expect(calls.readBusinessFillMaterial).not.toHaveBeenCalled();
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
  expect(summary).toContain("已完成本地取值");
  expect(summary).toContain("未授权模型，剩余可生成候选未发送");
  expect(summary).toContain("人工填写、报价和签章未改");
  expect(report).toHaveBeenCalledWith(summary);
});

test("独立商务标已确认模板也可本地取值", async () => {
  const { host, calls } = createHost({ mode: "business" });
  const { summary } = await run(host);
  expect(calls.resolveBusinessAuthorities).toHaveBeenCalledOnce();
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
  expect(summary).toContain("权威直取");
});

test("独立技术标不能自动回填商务草稿", async () => {
  const { host, calls } = createHost({ mode: "technical" });
  await expect(run(host)).rejects.toThrow(TechnicalDraftBlockedError);
  await expect(run(host)).rejects.toThrow("独立技术标");
  expect(calls.resolveBusinessAuthorities).not.toHaveBeenCalled();
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
});

test("未确认模板返回明确待办且不本地取值", async () => {
  const { host, calls } = createHost({
    confirmed: false,
    templateStep: "awaiting_confirmation",
  });
  const { summary } = await run(host);
  expect(summary).toContain("投标模板待确认");
  expect(calls.resolveBusinessAuthorities).not.toHaveBeenCalled();
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
});

test("没有投标模板时返回导入待办", async () => {
  const { host, calls } = createHost({
    confirmed: false,
    templateStep: "not_started",
    fill: fillState({
      confirmed: false,
      values: [],
      stats: { total: 0, filled: 0, unresolved: 0, na: 0 },
    }),
  });
  const { summary } = await run(host);
  expect(summary).toContain("还没有投标模板");
  expect(calls.resolveBusinessAuthorities).not.toHaveBeenCalled();
});

test("授权后核对模型版本并回填剩余可生成候选", async () => {
  const { host, calls } = createHost();
  host.authorizedRevision = "settings";
  const { summary } = await run(host);
  expect(calls.resolveBusinessAuthorities).toHaveBeenCalledOnce();
  expect(calls.readBusinessFillMaterial).toHaveBeenCalledWith("p");
  expect(calls.runBusinessFill).toHaveBeenCalledWith("p", {
    runId: "run-1",
    reviewKey,
    settingsRevision: "settings",
  });
  expect(summary).toContain("模型写入 1 项");
  expect(summary).toContain("人工填写、报价和签章未改");
});

test("授权模型 revision 与当前不一致时不发送", async () => {
  const { host, calls } = createHost();
  host.authorizedRevision = "old-settings";
  await expect(run(host)).rejects.toThrow("模型配置已变化");
  expect(calls.resolveBusinessAuthorities).toHaveBeenCalledOnce();
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
});

test("未配置文本模型时不能发送剩余候选", async () => {
  const { host, calls } = createHost({ modelReady: false });
  host.authorizedRevision = "settings";
  await expect(run(host)).rejects.toThrow("模型配置已变化");
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
});

test("重试跳过已有有效候选，不再发给模型", async () => {
  const filledAi = field({
    fieldId: "f-ai",
    status: "filled",
    source: "ai",
    value: "已有候选",
  });
  const { host, calls } = createHost({
    fill: fillState({
      confirmed: true,
      authorityResolved: 1,
      values: [
        field({
          fieldId: "f-auth",
          name: "项目编号",
          status: "filled",
          source: "tender",
        }),
        filledAi,
        field({
          fieldId: "f-user",
          name: "联系人",
          fillBy: "manual",
          source: "user",
          status: "filled",
          value: "人工值",
        }),
        field({
          fieldId: "f-sign",
          name: "法定代表人签字",
          signature: true,
          fillBy: "manual",
        }),
      ],
      manual: [
        {
          fieldId: "f-sign",
          name: "法定代表人签字",
          chapterId: "c1",
          reason: "签章位，需人工在原位盖章或签字",
        },
      ],
    }),
    material: { status: "blocked", reason: "field_required" },
  });
  host.authorizedRevision = "settings";
  const { summary, report } = await run(host);
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledWith(
    expect.stringContaining("已跳过 1 个有效候选"),
  );
  expect(summary).toContain("已完成本地取值");
  expect(summary).toContain("已跳过 1 个有效候选");
  expect(summary).toContain("人工填写、报价和签章未改");
});

test("已有回填在运行时不抢跑", async () => {
  const { host, calls, ctx } = createHost();
  ctx.fill = { ...ctx.fill, latest: runRecord({ status: "running" }) };
  await expect(run(host)).rejects.toThrow("已有一个回填任务在运行");
  expect(calls.resolveBusinessAuthorities).not.toHaveBeenCalled();
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
});

test("发送前取消时不启动回填", async () => {
  const controller = new AbortController();
  const { host, calls } = createHost();
  host.authorizedRevision = "settings";
  calls.readTextModel.mockImplementation(async () => {
    controller.abort();
    return textModel();
  });
  await expect(run(host, controller.signal)).rejects.toBeInstanceOf(
    TechnicalDraftCancelledError,
  );
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
  expect(calls.cancelBusinessFill).not.toHaveBeenCalled();
});

test("已发请求取消时尽力取消且不声称已撤回", async () => {
  const controller = new AbortController();
  const { host, calls } = createHost();
  host.authorizedRevision = "settings";
  calls.runBusinessFill.mockImplementation(async () => {
    controller.abort();
    return new Promise(() => undefined);
  });
  const error = await run(host, controller.signal).then(
    () => {
      throw new Error("应取消");
    },
    (cause: unknown) => cause,
  );
  expect(error).toBeInstanceOf(TechnicalDraftCancelledError);
  expect((error as Error).message).toBe("已取消自动回填。");
  expect((error as Error).message).not.toMatch(/撤回|已取消发送/);
  expect(calls.runBusinessFill).toHaveBeenCalledOnce();
  expect(calls.cancelBusinessFill).toHaveBeenCalledWith("p", "run-1");
});

test("取消后不发送后续请求", async () => {
  const controller = new AbortController();
  const { host, calls } = createHost();
  host.authorizedRevision = "settings";
  calls.runBusinessFill.mockImplementation(async () => {
    controller.abort();
    return { status: "stored", run: runRecord() };
  });
  await expect(run(host, controller.signal)).rejects.toBeInstanceOf(
    TechnicalDraftCancelledError,
  );
  expect(calls.runBusinessFill).toHaveBeenCalledOnce();
  expect(host.projects.readBusinessFill).toHaveBeenCalledTimes(1);
});

test("材料超出发送上限时给出明确提示且不发送", async () => {
  const { host, calls } = createHost({
    material: { status: "blocked", reason: "material_limit" },
  });
  host.authorizedRevision = "settings";
  await expect(run(host)).rejects.toThrow("材料超出单次调用上限");
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
});

test("回填失败时抛出明确提示并保留已有取值", async () => {
  const { host, calls } = createHost({
    fillResult: {
      status: "stored",
      run: runRecord({
        status: "failed",
        failure: { phase: "transport", reason: "timeout" },
      }),
    },
  });
  host.authorizedRevision = "settings";
  await expect(run(host)).rejects.toThrow("模型回填失败");
  await expect(run(host)).rejects.toThrow("有效候选下次会跳过");
  expect(calls.runBusinessFill).toHaveBeenCalled();
});

test("缺少项目编号时给出可执行提示", async () => {
  const { host } = createHost();
  const report = vi.fn();
  await expect(
    executeBusinessDraft(host, "  ", new AbortController().signal, report),
  ).rejects.toThrow("缺少项目编号");
});

test("runBusinessDraft 调用正式版 preload，不操作 DOM", async () => {
  const { host, calls } = createHost();
  vi.stubGlobal("window", {
    projects: host.projects,
    settings: host.settings,
  });
  const summary = await runBusinessDraft(
    "p",
    new AbortController().signal,
    vi.fn(),
  );
  expect(host.projects.open).toHaveBeenCalledWith("p");
  expect(calls.runBusinessFill).not.toHaveBeenCalled();
  expect(summary).toContain("已完成本地取值");
});
