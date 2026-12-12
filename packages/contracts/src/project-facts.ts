import type { DeliveryField } from "./delivery";

export interface ServicePeriodFact {
  key: "service_period";
  scopeVersion: number;
  outlineConfirmationId: string;
  analysisResultVersion: number;
  value: string;
  source: Pick<
    DeliveryField["source"],
    "fileId" | "generation" | "ordinal" | "row" | "label"
  >;
}

export type ServicePeriodReview =
  | { status: "outline_required" | "not_found" }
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
