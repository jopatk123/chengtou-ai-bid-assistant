import type { BusinessFieldValue } from "@chengtou/contracts";

export const queues = [
  "待复核",
  "AI 候选",
  "缺少信息",
  "附件",
  "签章",
] as const;
export type Queue = (typeof queues)[number];

export function queueFor(field: BusinessFieldValue): Queue | undefined {
  if (field.status === "na") return;
  if (field.needsReview || field.status === "stale") return "待复核";
  if (field.clauseText && field.status === "filled" && field.source === "rule")
    return "待复核";
  if (field.status === "filled")
    return field.source === "ai" ? "AI 候选" : undefined;
  if (field.signature) return "签章";
  if (field.kind === "attachment") return "附件";
  return "缺少信息";
}

export function relatedFields(fields: BusinessFieldValue[], id: string) {
  const source = fields.find((f) => f.fieldId === id);
  if (
    !source ||
    source.signature ||
    source.kind === "attachment" ||
    !source.name.trim()
  )
    return [];
  return fields.filter(
    (f) =>
      f.fieldId !== id &&
      f.name.trim() === source.name.trim() &&
      f.kind === source.kind &&
      !f.sharedGroupKey &&
      !f.signature &&
      f.status !== "na" &&
      !f.needsReview &&
      f.status !== "stale",
  );
}
