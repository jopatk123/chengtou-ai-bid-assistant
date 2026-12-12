import type { InfoField } from "./project-info";

export const servicePeriodLabels = [
  "服务期限",
  "服务期",
  "服务时间",
  "运维服务期",
  "工期",
  "完工期",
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
