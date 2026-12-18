import type {
  SectionBatchCandidate,
  SectionBatchState,
  StartSectionBatchResult,
} from "@chengtou/contracts";
import { sectionBatchStartMessages } from "../../../queries/sectionBatch";
import { sectionBlockerMessages } from "../../../queries/sectionBlockers";
import {
  adoptEmptySections,
  prepareFullWriting,
  unwritten,
} from "../steps/writing/full-writing";
import type { DraftProgress, TechnicalDraftHost } from "./technical-draft-host";
import {
  delay as defaultDelay,
  rethrowDraftError,
  stop,
  TechnicalDraftCancelledError,
  throwIfAborted,
} from "./technical-draft-stop";

const BATCH_LIMIT = 200;
const DEFAULT_CONCURRENCY = 2;
const POLL_MS = 500;

function uniqueTitles(items: { title: string }[]) {
  return [...new Set(items.map((item) => item.title))];
}

function blockerHint(items: SectionBatchCandidate[]) {
  const blocked = items.filter((item) => item.status === "blocked");
  if (!blocked.length) return;
  const reason = blocked[0].reason;
  const message = reason
    ? sectionBlockerMessages[reason]
    : "该小节当前不能发送。";
  const sample = uniqueTitles(blocked).slice(0, 5).join("、");
  stop(
    message +
      "自动制作不会绕过。请到写作与回填处理：" +
      sample +
      (blocked.length > 5 ? " 等" : "") +
      "。",
  );
}

function startHint(
  status: Exclude<StartSectionBatchResult["status"], "started">,
) {
  return sectionBatchStartMessages[status] + "自动制作不会强行绕过。";
}

async function waitForBatch(
  host: TechnicalDraftHost,
  projectId: string,
  batchId: string,
  signal: AbortSignal,
  report: DraftProgress,
) {
  const wait = host.delay ?? defaultDelay;
  while (true) {
    throwIfAborted(signal);
    const state = await host.projects.readSectionBatch(projectId, batchId);
    if (!state) stop("无法读取批量进度，请到写作与回填刷新后重试。");
    const finished = state.items.filter(
      (item) =>
        item.status === "completed" ||
        item.status === "failed" ||
        item.status === "blocked" ||
        item.status === "cancelled" ||
        item.status === "interrupted",
    ).length;
    if (state.status === "running") {
      report("正在批量生成正文 " + finished + "/" + state.items.length + "…");
      await wait(POLL_MS, signal);
      continue;
    }
    if (state.status === "paused")
      stop(
        "批量已暂停，请到写作与回填继续或取消后再试。自动制作不会强行恢复。",
      );
    return state;
  }
}

async function generateReady(
  host: TechnicalDraftHost,
  projectId: string,
  settingsRevision: string,
  ready: SectionBatchCandidate[],
  signal: AbortSignal,
  report: DraftProgress,
) {
  const api = host.projects;
  const createId = host.createBatchId ?? (() => crypto.randomUUID());
  for (let offset = 0; offset < ready.length; offset += BATCH_LIMIT) {
    throwIfAborted(signal);
    const chunk = ready.slice(offset, offset + BATCH_LIMIT);
    const batchId = createId();
    report(
      "正在发送 " +
        chunk.length +
        " 节材料并批量生成…" +
        (ready.length > BATCH_LIMIT
          ? "（第 " +
            (offset / BATCH_LIMIT + 1) +
            " 批，最多每批 " +
            BATCH_LIMIT +
            " 节）"
          : ""),
    );
    let started: StartSectionBatchResult;
    try {
      started = await api.startSectionBatch(projectId, {
        batchId,
        settingsRevision,
        concurrency: DEFAULT_CONCURRENCY,
        items: chunk.map((item) => ({
          chapterId: item.chapterId,
          reviewKey: item.reviewKey!,
        })),
      });
    } catch (error) {
      rethrowDraftError(error, "启动批量生成失败，请到写作与回填刷新后重试。");
    }
    if (started.status !== "started") stop(startHint(started.status));
    let state: SectionBatchState;
    try {
      state = await waitForBatch(host, projectId, batchId, signal, report);
    } catch (error) {
      if (error instanceof TechnicalDraftCancelledError)
        await api.cancelSectionBatch(projectId, batchId).catch(() => undefined);
      throw error;
    }
    if (state.status === "cancelled" || state.status === "interrupted")
      stop(
        "批量生成已" +
          (state.status === "cancelled" ? "取消" : "中断") +
          "，请到写作与回填核对后重试。已完成的小节会在下次跳过。",
      );
    const failed = state.items.filter((item) => item.status === "failed");
    if (failed.length)
      stop(
        "有 " +
          failed.length +
          " 节生成失败：" +
          uniqueTitles(failed).slice(0, 8).join("、") +
          "。请到写作与回填查看原因后重试，已完成的小节会跳过。",
      );
  }
}

async function adoptReady(
  api: TechnicalDraftHost["projects"],
  projectId: string,
  report: DraftProgress,
  signal: AbortSignal,
) {
  const preview = await api.readSectionBatchPreview(projectId);
  const result = await adoptEmptySections(api, projectId, preview, signal);
  if (result.adopted) report("已安全采用 " + result.adopted + " 节。");
  if (result.failed.length)
    stop(
      "未能采用，请核对：" +
        result.failed.join("、") +
        "。自动制作不会覆盖已有正文。",
    );
  return api.readSectionBatchPreview(projectId);
}

export async function runTechnicalWriting(
  host: TechnicalDraftHost,
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
) {
  throwIfAborted(signal);
  const api = host.projects;
  const existing = await api.readSectionBatch(projectId);
  if (existing?.status === "running" || existing?.status === "paused")
    stop(
      existing.status === "running"
        ? "已有未结束的批量，请等待完成、暂停或取消后再试。自动制作不会并行抢跑。"
        : "已有批量暂停中，请到写作与回填继续或取消后再试。自动制作不会强行恢复。",
    );

  const settings = await host.settings.readTextModel();
  throwIfAborted(signal);
  if (
    host.authorizedRevision !== undefined &&
    (settings.status !== "ready" ||
      settings.revision !== host.authorizedRevision)
  )
    stop("模型配置已变化，请重新授权自动起草。");
  report("正在补齐写作计划…");
  let prepared;
  try {
    prepared = await prepareFullWriting(api, projectId, undefined, signal);
  } catch (error) {
    rethrowDraftError(error, "准备全文失败，请到写作与回填刷新后重试。");
  }
  if (prepared.failed.length)
    report("未能保存计划：" + prepared.failed.join("、"));

  const leftoverPlans = unwritten(prepared.all).filter(
    (item) => item.reason === "plan_required",
  );
  if (leftoverPlans.length)
    stop(
      "仍有小节缺少可保存的默认计划，请到写作与回填核对这些章节：" +
        uniqueTitles(leftoverPlans).join("、") +
        "。",
    );

  const protectedCount = prepared.all.filter((item) => item.hasBody).length;
  if (protectedCount)
    report("已跳过 " + protectedCount + " 节已有正文（受保护，不会覆盖）。");

  if (prepared.ready.length) {
    if (settings.status !== "ready")
      stop("请先在设置中保存文本模型，再继续批量生成正文。");
    await generateReady(
      host,
      projectId,
      settings.revision,
      prepared.ready,
      signal,
      report,
    );
  } else if (!prepared.all.some((item) => item.hasCandidate || item.hasBody)) {
    blockerHint(unwritten(prepared.all));
    report("没有可新生成的小节。");
  }

  throwIfAborted(signal);
  report("正在安全采用空白小节的候选…");
  const after = await adoptReady(api, projectId, report, signal);
  const review = after.filter(
    (item) =>
      !item.hasBody &&
      item.hasCandidate &&
      (item.reviewReasons.length || item.status !== "ready"),
  );
  if (review.length)
    report(
      "有 " +
        review.length +
        " 节候选未达安全采用条件（篇幅、待填或依据问题），请到写作与回填核对：" +
        uniqueTitles(review).slice(0, 8).join("、") +
        "。",
    );
  const pending = unwritten(after);
  if (pending.length) blockerHint(pending);
  if (!after.length) stop("未找到可起草的小节，请核对目录和写作计划。");
  const missing = after.filter((item) => !item.hasBody);
  if (missing.length)
    return "还有 " + missing.length + " 节未采用，请到写作与回填核对。";
}
