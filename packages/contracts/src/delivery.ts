import type { InfoField } from "./project-info";

/** 施工招标确认工期时优先采用这些标签，避免把有效期或保修期当成工期。 */
export const constructionPeriodLabels = [
  "工期",
  "完工期",
  "计划工期",
  "总工期",
] as const;

export const serviceOnlyPeriodLabels = [
  "服务期限",
  "服务期",
  "服务时间",
  "运维服务期",
] as const;

export const servicePeriodLabels = [
  ...serviceOnlyPeriodLabels,
  ...constructionPeriodLabels,
] as const;

export const deliveryLabels = [
  ...servicePeriodLabels,
  "交货期限",
  "交货期",
  "交货时间",
  "交付期限",
  "交付时间",
  "交付要求",
  "交货要求",
  "服务要求",
] as const;
export interface DeliveryField {
  label: (typeof deliveryLabels)[number];
  value: string;
  source: InfoField["source"] & { row?: number };
}
export interface DeliveryState {
  lockedVersion: number | null;
  result: {
    version: number;
    scopeVersion: number;
    fields: DeliveryField[];
    userEdited?: boolean;
    manual?: import("./analysis-confirmation").ManualConclusion;
    error?: string;
  } | null;
}
