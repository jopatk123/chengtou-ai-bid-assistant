import {
  initialOutlineRequest,
  type OutlineSelectionState,
} from "@chengtou/contracts";
import { budgetOutline } from "../steps/outline/word-budget";
import type { ConfirmedAnalysis } from "./confirm-technical-analysis";
import type { DraftProgress, TechnicalDraftHost } from "./technical-draft-host";
import {
  rethrowDraftError,
  stop,
  throwIfAborted,
} from "./technical-draft-stop";

function currentOutline(selection: OutlineSelectionState) {
  return (
    !!selection.confirmation &&
    !selection.needsReview &&
    !selection.workspace?.staleSections
  );
}

function confirmReady(selection: OutlineSelectionState) {
  const review = selection.review;
  const work = selection.workspace;
  if (!review?.chapters.length)
    stop("请先生成或选择章节。可到目录编制发送并生成完整目录，或从原文选章。");
  if (review.blockingScoreIds.length)
    stop(
      "还有 " +
        review.blockingScoreIds.length +
        " 项技术评分未覆盖，自动制作不会绕过。请到目录编制映射到已选章节或填写不适用理由。",
    );
  if (!work) stop("无法读取目录工作区，请到目录编制刷新后重试。");
  return { review, work };
}

async function confirmExisting(
  api: TechnicalDraftHost["projects"],
  projectId: string,
  selection: OutlineSelectionState,
  report: DraftProgress,
) {
  if (currentOutline(selection)) {
    report("目录已确认，跳过。");
    return;
  }
  const { review, work } = confirmReady(selection);
  report("正在确认目录…");
  try {
    await api.confirmOutlineSelection(projectId, review.reviewKey, work.key);
  } catch (error) {
    rethrowDraftError(error, "确认目录失败，请到目录编制核对最新章节后重试。");
  }
  report("已确认目录。");
}

export async function adoptTechnicalOutline(
  host: TechnicalDraftHost,
  projectId: string,
  analysis: ConfirmedAnalysis,
  signal: AbortSignal,
  report: DraftProgress,
) {
  throwIfAborted(signal);
  report("正在核对目录…");
  const api = host.projects;
  const selection = await api.readOutlineSelection(projectId);
  const draft = await api.readOutlineDraft(projectId);
  throwIfAborted(signal);
  const work = selection.workspace;
  const staleDraft =
    draft &&
    (draft.needsReview ||
      draft.scopeVersion !== analysis.scopeVersion ||
      draft.analysisRevision !== analysis.analysisRevision);

  if (staleDraft)
    stop(
      "目录草稿因投标范围或解析变化已过期，自动制作不会覆盖。请到目录编制核对最新章节后再继续。",
    );
  if (selection.needsReview && selection.confirmation)
    stop(
      "目录或评分映射已变化，旧确认不用于当前写作。请到目录编制核对后再确认，自动制作不会覆盖已有目录。",
    );
  if (work?.staleSections && selection.confirmation)
    stop(
      "目录有改动尚未确认，自动制作不会覆盖已有目录。请到目录编制核对章节和评分关联后确认。",
    );

  const existingChapters = work?.chapters.length
    ? work.chapters
    : (draft?.chapters ?? []);
  if (existingChapters.length) {
    await confirmExisting(api, projectId, selection, report);
    return;
  }

  const settings = await host.settings.readTextModel();
  throwIfAborted(signal);
  if (
    host.authorizedRevision !== undefined &&
    (settings.status !== "ready" ||
      settings.revision !== host.authorizedRevision)
  )
    stop("模型配置已变化，请重新授权自动起草。");
  if (settings.status !== "ready")
    stop("请先在设置中保存文本模型，再到工作台授权自动制作技术草稿。");
  if (!work) stop("无法读取目录工作区，请到目录编制刷新后重试。");

  report("正在生成目录…");
  let proposal;
  try {
    proposal = await api.suggestInitialOutline(
      projectId,
      analysis.analysisRevision,
      settings.revision,
      { key: work.key },
    );
  } catch (error) {
    rethrowDraftError(error, "生成目录失败，请到目录编制核对模型配置后重试。");
  }
  const budget = budgetOutline(proposal);
  if (!budget.valid)
    stop("生成的目录字数分配无效，请到目录编制重新生成或手工调整后再继续。");
  if (!budget.proposal.chapters.length)
    stop("模型未给出可用章节，请到目录编制从原文选章或重新生成。");

  const request = {
    ...initialOutlineRequest(
      budget.proposal,
      analysis.scopeVersion,
      analysis.confirmedAt,
      analysis.analysisRevision,
    ),
    expectedVersion: work.version,
    replaceKey: work.key,
  };
  throwIfAborted(signal);
  report("正在保存目录草稿…");
  let saved;
  try {
    saved = await api.saveOutlineDraft(projectId, request);
  } catch (error) {
    rethrowDraftError(error, "保存目录失败，请到目录编制核对后重试。");
  }
  if (saved.status === "conflict")
    stop("目录已变化，自动制作不会覆盖。请到目录编制刷新后核对。");
  if (saved.status !== "saved") stop("保存目录失败，请到目录编制核对后重试。");

  const next = await api.readOutlineSelection(projectId);
  throwIfAborted(signal);
  await confirmExisting(api, projectId, next, report);
}
