import {
  constructionPeriodLabels,
  periodNoun,
  serviceOnlyPeriodLabels,
  type TenderKind,
} from "@chengtou/contracts";
import type {
  DraftProgress,
  TechnicalDraftProjects,
} from "./technical-draft-host";
import {
  rethrowDraftError,
  stop,
  throwIfAborted,
} from "./technical-draft-stop";

export async function periodKindOf(
  api: Pick<TechnicalDraftProjects, "delivery">,
  projectId: string,
): Promise<TenderKind> {
  const delivery = await api.delivery(projectId);
  const labels = (delivery.result?.fields ?? []).map((field) => field.label);
  const construction = labels.some((label) =>
    (constructionPeriodLabels as readonly string[]).includes(label),
  );
  const service = labels.some((label) =>
    (serviceOnlyPeriodLabels as readonly string[]).includes(label),
  );
  return construction && !service ? "construction" : "service";
}

export async function confirmTechnicalPeriod(
  api: TechnicalDraftProjects,
  projectId: string,
  signal: AbortSignal,
  report: DraftProgress,
) {
  throwIfAborted(signal);
  const noun = periodNoun(await periodKindOf(api, projectId));
  report(`正在核对${noun}…`);
  const state = await api.readServicePeriod(projectId);
  const review = state.review;
  if (state.confirmation && !state.needsReview) {
    report(`${noun}已确认，跳过。`);
    return;
  }
  if (review.status === "outline_required")
    stop(`确认${noun}前需先完成目录确认。请先处理目录编制中的待办。`);
  if (review.status === "scope_required")
    stop(`请先锁定投标范围后再确认${noun}。`);
  if (review.status === "not_found")
    stop(`未找到明确的${noun}，请到项目事实核对原文或补录后确认。`);

  const unique =
    review.status === "ready"
      ? { key: review.reviewKey, value: review.fact.value }
      : review.status === "ambiguous" &&
          review.candidates.length &&
          review.candidates.every(
            (candidate) =>
              candidate.value.trim() === review.candidates[0].value.trim(),
          )
        ? {
            key: review.candidates[0].reviewKey,
            value: review.candidates[0].value,
          }
        : null;
  if (!unique)
    stop(`${noun}存在多种表述，需要人工决定。请到项目事实对照出处确认。`);
  if (
    state.confirmation &&
    state.confirmation.fact.value.trim() !== unique.value.trim()
  )
    stop(`已确认的${noun}与当前解析不一致，请到项目事实核对后重新确认。`);

  throwIfAborted(signal);
  report(`正在确认${noun}…`);
  try {
    await api.confirmServicePeriod(projectId, unique.key);
  } catch (error) {
    rethrowDraftError(error, `确认${noun}失败，请到项目事实刷新后重试。`);
  }
  report(`已确认${noun}。`);
}
