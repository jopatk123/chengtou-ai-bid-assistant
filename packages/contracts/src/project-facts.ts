import type { DeliveryField } from "./delivery";

export interface ServicePeriodFact {
  key: "service_period";
  scopeVersion: number;
  /** 历史确认快照可能带目录编号；当前核对不再写入，也不用它做依据。 */
  outlineConfirmationId?: string;
  analysisResultVersion: number;
  value: string;
  source: Pick<
    DeliveryField["source"],
    "fileId" | "generation" | "ordinal" | "row" | "label"
  >;
}

export type ServicePeriodReview =
  | { status: "outline_required" | "scope_required" | "not_found" }
  | {
      status: "ambiguous";
      candidates: (ServicePeriodFact & { reviewKey: string })[];
    }
  | { status: "ready"; reviewKey: string; fact: ServicePeriodFact };

export interface ServicePeriodConfirmation {
  id: string;
  confirmedAt: string;
  fact: ServicePeriodFact;
}

export interface ServicePeriodState {
  review: ServicePeriodReview;
  confirmation: ServicePeriodConfirmation | null;
  needsReview: boolean;
}
