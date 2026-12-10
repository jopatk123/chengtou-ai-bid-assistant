import type { InfoField } from "./project-info";

export interface PurchaserField {
  label: "采购人" | "联系人" | "联系电话" | "联系方式";
  value: string;
  source: InfoField["source"] & { row?: number };
}
export interface PurchaserState {
  lockedVersion: number | null;
  result: {
    version: number;
    scopeVersion: number;
    fields: PurchaserField[];
    userEdited?: boolean;
    manual?: import("./analysis-confirmation").ManualConclusion;
    error?: string;
  } | null;
}
