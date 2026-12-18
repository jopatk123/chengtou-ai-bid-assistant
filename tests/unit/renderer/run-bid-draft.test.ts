import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { WorkMode } from "@chengtou/contracts";
import { runBidDraft } from "../../../apps/desktop/src/renderer/features/workbench/automation/runBidDraft";
import {
  TechnicalDraftBlockedError,
  TechnicalDraftCancelledError,
} from "../../../apps/desktop/src/renderer/features/workbench/automation/technical-draft-stop";

const { runTechnicalDraft, runBusinessDraft, confirmTechnicalAnalysis } =
  vi.hoisted(() => ({
    runTechnicalDraft: vi.fn(),
    runBusinessDraft: vi.fn(),
    confirmTechnicalAnalysis: vi.fn(),
  }));

vi.mock(
  "../../../apps/desktop/src/renderer/features/workbench/automation/runTechnicalDraft",
  () => ({ runTechnicalDraft }),
);
vi.mock(
  "../../../apps/desktop/src/renderer/features/workbench/automation/runBusinessDraft",
  () => ({ runBusinessDraft }),
);
vi.mock(
  "../../../apps/desktop/src/renderer/features/workbench/automation/confirm-technical-analysis",
  () => ({ confirmTechnicalAnalysis }),
);

const TECH_DONE = "技术草稿自动制作完成。请抽查目录、服务期限和正文后再导出。";
const BIZ_DONE = "商务草稿已完成本地回填。";
const projectsStub = { id: "projects" };

function both(mode: WorkMode = "full") {
  return {
    mode,
    technical: true,
    business: true,
    revision: "rev1",
  };
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = () => res();
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.stubGlobal("window", { projects: projectsStub });
  runTechnicalDraft.mockImplementation(
    async (
      _projectId: string,
      _signal: AbortSignal,
      report: (message: string) => void,
    ) => {
      report(TECH_DONE);
    },
  );
  runBusinessDraft.mockResolvedValue(BIZ_DONE);
  confirmTechnicalAnalysis.mockResolvedValue({
    scopeVersion: 1,
    confirmedAt: "2026-01-01T00:00:00.000Z",
    analysisRevision: "rev1",
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test("未选择技术或商务时禁止空任务", async () => {
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), {
      mode: "full",
      technical: false,
      business: false,
    }),
  ).rejects.toThrow(TechnicalDraftBlockedError);
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), {
      mode: "full",
      technical: false,
      business: false,
    }),
  ).rejects.toThrow("未选择要制作的草稿");
  expect(runTechnicalDraft).not.toHaveBeenCalled();
  expect(runBusinessDraft).not.toHaveBeenCalled();
});

test("独立商务标不能制作技术草稿", async () => {
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), {
      mode: "business",
      technical: true,
      business: true,
      revision: "rev1",
    }),
  ).rejects.toThrow("独立商务标");
  expect(runTechnicalDraft).not.toHaveBeenCalled();
  expect(runBusinessDraft).not.toHaveBeenCalled();
});

test("独立技术标不能制作商务草稿", async () => {
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), {
      mode: "technical",
      technical: true,
      business: true,
      revision: "rev1",
    }),
  ).rejects.toThrow("独立技术标");
  expect(runTechnicalDraft).not.toHaveBeenCalled();
  expect(runBusinessDraft).not.toHaveBeenCalled();
});

test("技术草稿必须有授权模型版本", async () => {
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), {
      mode: "full",
      technical: true,
      business: false,
    }),
  ).rejects.toThrow("授权当前文本模型");
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), {
      mode: "full",
      technical: true,
      business: true,
      revision: "  ",
    }),
  ).rejects.toThrow("授权当前文本模型");
  expect(runTechnicalDraft).not.toHaveBeenCalled();
  expect(runBusinessDraft).not.toHaveBeenCalled();
});

test("纯技术沿用旧行为：不预确认解析、不跑商务，返回最后进度", async () => {
  const report = vi.fn();
  const ac = new AbortController();
  const summary = await runBidDraft("p", ac.signal, report, {
    mode: "technical",
    technical: true,
    business: false,
    revision: "rev1",
  });
  expect(summary).toBe(TECH_DONE);
  expect(runTechnicalDraft).toHaveBeenCalledOnce();
  expect(runTechnicalDraft).toHaveBeenCalledWith(
    "p",
    ac.signal,
    expect.any(Function),
    "rev1",
  );
  expect(runBusinessDraft).not.toHaveBeenCalled();
  expect(confirmTechnicalAnalysis).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledWith(TECH_DONE);
});

test("纯商务可无模型本地执行，取消信号原样下传", async () => {
  const report = vi.fn();
  const ac = new AbortController();
  const summary = await runBidDraft("p", ac.signal, report, {
    mode: "business",
    technical: false,
    business: true,
  });
  expect(summary).toBe(BIZ_DONE);
  expect(runBusinessDraft).toHaveBeenCalledWith(
    "p",
    ac.signal,
    report,
    undefined,
  );
  expect(runTechnicalDraft).not.toHaveBeenCalled();
  expect(confirmTechnicalAnalysis).not.toHaveBeenCalled();
});

test("两项都选时先确认招标解析再并行，摘要包含双方结果", async () => {
  const order: string[] = [];
  const techHold = deferred();
  const bizHold = deferred();
  confirmTechnicalAnalysis.mockImplementation(async () => {
    order.push("confirm");
  });
  runTechnicalDraft.mockImplementation(async (_id, _s, report) => {
    order.push("tech-start");
    report("正在生成技术目录");
    await techHold.promise;
    report(TECH_DONE);
  });
  runBusinessDraft.mockImplementation(async (_id, _s, report) => {
    order.push("biz-start");
    report("正在本地取值");
    await bizHold.promise;
    return BIZ_DONE;
  });
  const report = vi.fn();
  const ac = new AbortController();
  const pending = runBidDraft("p", ac.signal, report, both());
  await vi.waitFor(() => {
    expect(order[0]).toBe("confirm");
    expect(order).toContain("tech-start");
    expect(order).toContain("biz-start");
    expect(order.indexOf("confirm")).toBeLessThan(order.indexOf("tech-start"));
    expect(order.indexOf("confirm")).toBeLessThan(order.indexOf("biz-start"));
  });
  expect(runTechnicalDraft).toHaveBeenCalledWith(
    "p",
    ac.signal,
    expect.any(Function),
    "rev1",
  );
  expect(runBusinessDraft).toHaveBeenCalledWith(
    "p",
    ac.signal,
    expect.any(Function),
    "rev1",
  );
  expect(confirmTechnicalAnalysis).toHaveBeenCalledWith(
    projectsStub,
    "p",
    ac.signal,
    report,
  );
  expect(report.mock.calls.flat().join("\n")).toMatch(/技术：.*商务：/);
  techHold.resolve();
  bizHold.resolve();
  const summary = await pending;
  expect(summary).toContain(TECH_DONE);
  expect(summary).toContain(BIZ_DONE);
});

test("招标解析确认失败时不阻断本地商务，并告知原因", async () => {
  confirmTechnicalAnalysis.mockRejectedValue(
    new TechnicalDraftBlockedError("请先锁定投标范围后再自动制作技术草稿。"),
  );
  const report = vi.fn();
  const summary = await runBidDraft(
    "p",
    new AbortController().signal,
    report,
    both(),
  );
  expect(runTechnicalDraft).not.toHaveBeenCalled();
  expect(runBusinessDraft).toHaveBeenCalledOnce();
  expect(runBusinessDraft.mock.calls[0][3]).toBeUndefined();
  expect(summary).toContain("请先锁定投标范围");
  expect(summary).toContain(BIZ_DONE);
  expect(report.mock.calls.flat().join("\n")).toContain(
    "将继续仅用本地资料回填商务草稿，已授权的商务 AI 候选本次不执行",
  );
});

test("解析确认失败且商务也失败时抛出双方原因", async () => {
  confirmTechnicalAnalysis.mockRejectedValue(
    new TechnicalDraftBlockedError("请先完成六项本地解析。"),
  );
  runBusinessDraft.mockRejectedValue(
    new TechnicalDraftBlockedError("请先确认投标模板。"),
  );
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), both()),
  ).rejects.toThrow("请先完成六项本地解析");
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), both()),
  ).rejects.toThrow("请先确认投标模板");
  expect(runTechnicalDraft).not.toHaveBeenCalled();
});

test("并行时技术失败不吞商务结果", async () => {
  runTechnicalDraft.mockRejectedValue(
    new TechnicalDraftBlockedError("目录有改动尚未确认。"),
  );
  const summary = await runBidDraft(
    "p",
    new AbortController().signal,
    vi.fn(),
    both(),
  );
  expect(runBusinessDraft).toHaveBeenCalledOnce();
  expect(summary).toContain("目录有改动尚未确认");
  expect(summary).toContain(BIZ_DONE);
});

test("并行时商务失败不吞技术结果", async () => {
  runBusinessDraft.mockRejectedValue(
    new TechnicalDraftBlockedError("请先确认投标模板。"),
  );
  const summary = await runBidDraft(
    "p",
    new AbortController().signal,
    vi.fn(),
    both(),
  );
  expect(runTechnicalDraft).toHaveBeenCalledOnce();
  expect(summary).toContain(TECH_DONE);
  expect(summary).toContain("请先确认投标模板");
});

test("并行双方都失败时抛出双方原因", async () => {
  runTechnicalDraft.mockRejectedValue(
    new TechnicalDraftBlockedError("技术评分未覆盖。"),
  );
  runBusinessDraft.mockRejectedValue(
    new TechnicalDraftBlockedError("请先确认投标模板。"),
  );
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), both()),
  ).rejects.toThrow("技术评分未覆盖");
  await expect(
    runBidDraft("p", new AbortController().signal, vi.fn(), both()),
  ).rejects.toThrow("请先确认投标模板");
});

test("开始前已取消则不启动任何任务", async () => {
  const ac = new AbortController();
  ac.abort();
  await expect(
    runBidDraft("p", ac.signal, vi.fn(), both()),
  ).rejects.toBeInstanceOf(TechnicalDraftCancelledError);
  expect(confirmTechnicalAnalysis).not.toHaveBeenCalled();
  expect(runTechnicalDraft).not.toHaveBeenCalled();
  expect(runBusinessDraft).not.toHaveBeenCalled();
});

test("解析确认阶段取消时不跑商务", async () => {
  const ac = new AbortController();
  confirmTechnicalAnalysis.mockImplementation(async () => {
    ac.abort();
    throw new TechnicalDraftCancelledError();
  });
  await expect(
    runBidDraft("p", ac.signal, vi.fn(), both()),
  ).rejects.toBeInstanceOf(TechnicalDraftCancelledError);
  expect(runTechnicalDraft).not.toHaveBeenCalled();
  expect(runBusinessDraft).not.toHaveBeenCalled();
});

test("并行取消会把同一信号传给两侧", async () => {
  const ac = new AbortController();
  runTechnicalDraft.mockImplementation(async (_id, signal) => {
    if (signal.aborted) throw new TechnicalDraftCancelledError();
    ac.abort();
    throw new TechnicalDraftCancelledError();
  });
  runBusinessDraft.mockImplementation(async (_id, signal) => {
    if (signal.aborted) throw new TechnicalDraftCancelledError();
    return BIZ_DONE;
  });
  await expect(
    runBidDraft("p", ac.signal, vi.fn(), both()),
  ).rejects.toBeInstanceOf(TechnicalDraftCancelledError);
  expect(runTechnicalDraft.mock.calls[0]?.[1]).toBe(ac.signal);
  expect(runBusinessDraft.mock.calls[0]?.[1]).toBe(ac.signal);
});
