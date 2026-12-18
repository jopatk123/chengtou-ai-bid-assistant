import type {
  BusinessFillRun,
  BusinessFillState,
  ProjectBridge,
  ProjectSummary,
  RunBusinessFillRequest,
  SettingsBridge,
} from "@chengtou/contracts";
import { businessFillProblems } from "../../../queries/businessFill";
import type { DraftProgress } from "./technical-draft-host";
import {
  delay as defaultDelay,
  rethrowDraftError,
  stop,
  TechnicalDraftCancelledError,
} from "./technical-draft-stop";

export {
  TechnicalDraftBlockedError,
  TechnicalDraftCancelledError,
} from "./technical-draft-stop";

const POLL_MS = 500;
const CANCELLED = "已取消自动回填。";

export type BusinessDraftProjects = Pick<
  ProjectBridge,
  | "open"
  | "readBusinessFill"
  | "readBusinessFillMaterial"
  | "resolveBusinessAuthorities"
  | "runBusinessFill"
  | "cancelBusinessFill"
>;

export type BusinessDraftHost = {
  authorizedRevision?: string;
  projects: BusinessDraftProjects;
  settings: Pick<SettingsBridge, "readTextModel">;
  delay?: (ms: number, signal: AbortSignal) => Promise<void>;
  createRunId?: () => string;
};

function abortError() {
  return new TechnicalDraftCancelledError(CANCELLED);
}

function throwIfCancelled(signal: AbortSignal) {
  if (signal.aborted) throw abortError();
}

function templateTodo(project: ProjectSummary, fill: BusinessFillState) {
  const status = project.steps.template;
  if (status === "awaiting_confirmation")
    return "投标模板待确认，请先确认字段清单后再自动回填。";
  if (status === "stale")
    return "投标模板需复核，请先确认字段清单后再自动回填。";
  if (fill.stats.total === 0) return businessFillProblems.template_required;
  return businessFillProblems.template_unconfirmed;
}

function validCandidateCount(fill: BusinessFillState) {
  return fill.values.filter(
    (item) =>
      !item.needsReview && item.status === "filled" && item.source === "ai",
  ).length;
}

function hasGeneratableGap(fill: BusinessFillState) {
  return fill.values.some(
    (item) =>
      item.fillBy === "ai" &&
      item.status !== "filled" &&
      item.status !== "na" &&
      item.status !== "stale" &&
      !item.signature &&
      item.kind !== "attachment" &&
      item.source !== "user",
  );
}

function summarize(input: {
  fill: BusinessFillState;
  skipped: number;
  sentAi: boolean;
  applied?: number;
  remainingGeneratable?: boolean;
}) {
  const parts: string[] = [];
  if (input.sentAi && (input.applied ?? 0) > 0)
    parts.push(
      "已完成本地取值并回填剩余候选：权威直取 " +
        input.fill.authorityResolved +
        " 项，模型写入 " +
        input.applied +
        " 项。",
    );
  else
    parts.push(
      "已完成本地取值：权威直取 " + input.fill.authorityResolved + " 项。",
    );
  if (!input.sentAi && input.remainingGeneratable)
    parts.push("未授权模型，剩余可生成候选未发送。");
  if (input.skipped) parts.push("已跳过 " + input.skipped + " 个有效候选。");
  parts.push("人工填写、报价和签章未改。");
  if (input.fill.manual.length)
    parts.push("还有 " + input.fill.manual.length + " 项待人工核对。");
  return parts.join("");
}

function finishSummary(
  fill: BusinessFillState,
  skipped: number,
  sentAi: boolean,
  applied: number | undefined,
  remainingGeneratable: boolean,
  report: DraftProgress,
) {
  const summary = summarize({
    fill,
    skipped,
    sentAi,
    applied,
    remainingGeneratable,
  });
  report(summary);
  return summary;
}

function interpretRun(run: BusinessFillRun, signal: AbortSignal) {
  throwIfCancelled(signal);
  if (run.status === "cancelled" || run.status === "interrupted")
    stop(
      "回填已" +
        (run.status === "cancelled" ? "取消" : "中断") +
        "，请到写作与回填核对后重试。已有取值会保留，有效候选下次会跳过。",
    );
  if (run.status === "input_changed") stop(businessFillProblems.input_changed);
  if (run.status === "failed")
    stop(
      "模型回填失败，请到写作与回填查看原因后重试。已有取值会保留，有效候选下次会跳过。",
    );
}

async function completeAiFill(
  host: BusinessDraftHost,
  projectId: string,
  request: RunBusinessFillRequest,
  signal: AbortSignal,
  report: DraftProgress,
): Promise<BusinessFillRun> {
  const api = host.projects;
  report("正在把剩余可生成字段发给模型…");
  throwIfCancelled(signal);
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => {
      reject(abortError());
      void api
        .cancelBusinessFill(projectId, request.runId)
        .catch(() => undefined);
    };
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    const result = await Promise.race([
      api.runBusinessFill(projectId, request),
      cancelled,
    ]);
    throwIfCancelled(signal);
    if (result.status !== "stored") stop(businessFillProblems[result.status]);
    let run = result.run;
    while (run.status === "running") {
      report("正在等待模型回填…");
      await (host.delay ?? defaultDelay)(POLL_MS, signal);
      throwIfCancelled(signal);
      const state = await Promise.race([
        api.readBusinessFill(projectId),
        cancelled,
      ]);
      if (state.latest?.id !== request.runId)
        stop("回填任务已变化，请刷新后核对。");
      run = state.latest;
    }
    interpretRun(run, signal);
    return run;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export async function executeBusinessDraft(
  host: BusinessDraftHost,
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
): Promise<string> {
  throwIfCancelled(signal);
  if (!projectId.trim()) stop("缺少项目编号，请从工作台重新授权自动回填。");

  const api = host.projects;
  const project = await api.open(projectId);
  if (!project) stop("无法打开该项目，请确认项目仍在工作台中。");
  if (project.mode === "technical")
    stop("当前项目为独立技术标，没有商务模板，无法自动回填商务草稿。");

  let fill = await api.readBusinessFill(projectId);
  throwIfCancelled(signal);
  if (fill.latest?.status === "running")
    stop("已有一个回填任务在运行，等它结束再试。自动回填不会并行抢跑。");
  if (!fill.confirmed) {
    const todo = templateTodo(project, fill);
    report(todo);
    return todo;
  }

  report("开始自动回填商务草稿。");
  throwIfCancelled(signal);
  try {
    fill = await api.resolveBusinessAuthorities(projectId);
  } catch (error) {
    throwIfCancelled(signal);
    rethrowDraftError(error, "本地取值失败，请到写作与回填刷新后重试。");
  }
  throwIfCancelled(signal);

  const skipped = validCandidateCount(fill);
  if (skipped) report("已跳过 " + skipped + " 个有效候选（不会覆盖）。");

  if (host.authorizedRevision === undefined)
    return finishSummary(
      fill,
      skipped,
      false,
      undefined,
      hasGeneratableGap(fill),
      report,
    );

  const settings = await host.settings.readTextModel();
  throwIfCancelled(signal);
  if (
    settings.status !== "ready" ||
    settings.revision !== host.authorizedRevision
  )
    stop("模型配置已变化，请重新授权自动回填。");

  if (fill.latest?.status === "running")
    stop("已有一个回填任务在运行，等它结束再试。自动回填不会并行抢跑。");

  const material = await api.readBusinessFillMaterial(projectId);
  throwIfCancelled(signal);
  if (material.status === "blocked") {
    if (material.reason === "field_required")
      return finishSummary(fill, skipped, false, undefined, false, report);
    if (
      material.reason === "template_unconfirmed" ||
      material.reason === "template_required"
    ) {
      const todo = templateTodo(project, { ...fill, confirmed: false });
      report(todo);
      return todo;
    }
    stop(
      material.reason === "material_limit"
        ? businessFillProblems.request_limit
        : businessFillProblems[material.reason],
    );
  }

  const runId = host.createRunId?.() ?? crypto.randomUUID();
  throwIfCancelled(signal);
  const run = await completeAiFill(
    host,
    projectId,
    {
      runId,
      reviewKey: material.reviewKey,
      settingsRevision: settings.revision,
    },
    signal,
    report,
  );
  throwIfCancelled(signal);
  fill = await api.readBusinessFill(projectId);
  throwIfCancelled(signal);
  return finishSummary(fill, skipped, true, run.applied, false, report);
}

export async function runBusinessDraft(
  projectId: string,
  signal: AbortSignal,
  report: (message: string) => void,
  authorizedRevision?: string,
): Promise<string> {
  try {
    return await executeBusinessDraft(
      {
        projects: window.projects,
        settings: window.settings,
        authorizedRevision,
      },
      projectId,
      signal,
      report,
    );
  } catch (error) {
    rethrowDraftError(error, "自动回填未完成，请按提示处理后重试。");
  }
}
