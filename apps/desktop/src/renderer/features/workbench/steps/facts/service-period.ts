import type { ServicePeriodReview } from "@chengtou/contracts";

/** 唯一明确或多处文字相同的期限可自动继承；冲突须人工选择。 */
export function uniqueServicePeriod(review: ServicePeriodReview | undefined) {
  if (review?.status === "ready")
    return { key: review.reviewKey, value: review.fact.value };
  if (
    review?.status === "ambiguous" &&
    review.candidates.length &&
    review.candidates.every(
      (candidate) =>
        candidate.value.trim() === review.candidates[0].value.trim(),
    )
  )
    return {
      key: review.candidates[0].reviewKey,
      value: review.candidates[0].value,
    };
  return null;
}

export function servicePeriodNeedsParse(
  status: ServicePeriodReview["status"] | undefined,
) {
  return status === "scope_required" || status === "outline_required";
}
