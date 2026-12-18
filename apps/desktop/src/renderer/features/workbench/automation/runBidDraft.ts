import type { WorkMode } from "@chengtou/contracts";
import { confirmTechnicalAnalysis } from "./confirm-technical-analysis";
import { runBusinessDraft } from "./runBusinessDraft";
import { runTechnicalDraft } from "./runTechnicalDraft";
import type { DraftProgress } from "./technical-draft-host";
import {
  rethrowDraftError,
  stop,
  TechnicalDraftCancelledError,
  throwIfAborted,
} from "./technical-draft-stop";

type BidDraftOptions = {
  mode: WorkMode;
  technical: boolean;
  business: boolean;
  revision?: string;
};

function reasonText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim())
    return error.message.trim();
  return fallback;
}

function isCancelled(error: unknown, signal: AbortSignal): boolean {
  return (
    signal.aborted ||
    error instanceof TechnicalDraftCancelledError ||
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function joinSentences(parts: string[]): string {
  return parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (/[。！？]$/.test(part) ? part : part + "。"))
    .join("");
}

function authorizedRevision(options: BidDraftOptions): string | undefined {
  const revision = options.revision?.trim();
  return revision || undefined;
}

function assertTask(projectId: string, options: BidDraftOptions) {
  if (!projectId.trim()) stop("缺少项目编号，请从工作台重新授权自动制作。");
  if (!options.technical && !options.business)
    stop("未选择要制作的草稿。请至少选择技术或商务后再开始。");
  if (options.technical && options.mode === "business")
    stop("当前项目为独立商务标，没有技术目录和正文，无法自动制作技术草稿。");
  if (options.business && options.mode === "technical")
    stop("当前项目为独立技术标，没有商务底稿，无法自动制作商务草稿。");
  if (options.technical && !authorizedRevision(options))
    stop("自动制作技术草稿需要授权当前文本模型。请在工作台确认授权后再试。");
}

async function runTechnical(
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
  revision: string | undefined,
): Promise<string> {
  let last = "";
  await runTechnicalDraft(
    projectId,
    signal,
    (message) => {
      last = message;
      report(message);
    },
    revision,
  );
  return last.trim() || "技术草稿自动制作完成。";
}

function describeResult(
  label: "技术草稿" | "商务草稿",
  result: PromiseSettledResult<string>,
  signal: AbortSignal,
): { ok: boolean; cancelled: boolean; error?: unknown; text: string } {
  if (result.status === "fulfilled")
    return { ok: true, cancelled: false, text: result.value };
  const error = result.reason;
  const cancelled = isCancelled(error, signal);
  return {
    ok: false,
    cancelled,
    error,
    text:
      label +
      (cancelled
        ? "已取消。"
        : "未完成：" + reasonText(error, label + "未完成")),
  };
}

function finishCombined(
  technical: ReturnType<typeof describeResult>,
  business: ReturnType<typeof describeResult>,
  report: DraftProgress,
): string {
  const summary = joinSentences([technical.text, business.text]);
  if (technical.cancelled || business.cancelled) {
    if (technical.ok || business.ok) report(summary);
    const cancelled =
      (technical.cancelled ? technical.error : undefined) ??
      (business.cancelled ? business.error : undefined);
    if (cancelled instanceof Error) throw cancelled;
    throw new TechnicalDraftCancelledError();
  }
  if (!technical.ok && !business.ok) stop(summary);
  report(summary);
  return summary;
}

async function runBusinessAfterAnalysisFailure(
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
  analysisError: unknown,
): Promise<string> {
  const reason = reasonText(analysisError, "招标解析未能确认");
  report(
    joinSentences([
      "招标解析未能确认，技术草稿暂不执行：" + reason,
      "将继续仅用本地资料回填商务草稿，已授权的商务 AI 候选本次不执行。",
    ]),
  );
  try {
    const business = await runBusinessDraft(
      projectId,
      signal,
      report,
      undefined,
    );
    const summary = joinSentences(["技术草稿未完成：" + reason, business]);
    report(summary);
    return summary;
  } catch (error) {
    if (isCancelled(error, signal)) throw error;
    stop(
      joinSentences([
        "技术草稿未完成：" + reason,
        "商务草稿未完成：" + reasonText(error, "商务草稿未完成"),
      ]),
    );
  }
}

async function runBoth(
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
  revision: string | undefined,
): Promise<string> {
  throwIfAborted(signal);
  report("开始自动制作技术草稿和商务草稿。");
  try {
    await confirmTechnicalAnalysis(window.projects, projectId, signal, report);
  } catch (error) {
    if (isCancelled(error, signal)) throw error;
    return runBusinessAfterAnalysisFailure(projectId, signal, report, error);
  }
  throwIfAborted(signal);
  report("招标解析已就绪，开始并行制作技术草稿和商务草稿。");
  let technicalMessage = "进行中";
  let businessMessage = "进行中";
  const publish = () =>
    report(`技术：${technicalMessage}；商务：${businessMessage}`);
  const [technicalResult, businessResult] = await Promise.allSettled([
    runTechnical(
      projectId,
      signal,
      (message) => {
        technicalMessage = message;
        publish();
      },
      revision,
    ),
    runBusinessDraft(
      projectId,
      signal,
      (message) => {
        businessMessage = message;
        publish();
      },
      revision,
    ),
  ]);
  return finishCombined(
    describeResult("技术草稿", technicalResult, signal),
    describeResult("商务草稿", businessResult, signal),
    report,
  );
}

export async function runBidDraft(
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
  options: BidDraftOptions,
): Promise<string> {
  try {
    throwIfAborted(signal);
    assertTask(projectId, options);
    const revision = authorizedRevision(options);
    if (options.technical && !options.business)
      return await runTechnical(projectId, signal, report, revision);
    if (options.business && !options.technical)
      return await runBusinessDraft(projectId, signal, report, revision);
    return await runBoth(projectId, signal, report, revision);
  } catch (error) {
    rethrowDraftError(error, "自动制作未完成，请按提示处理后重试。");
  }
}
