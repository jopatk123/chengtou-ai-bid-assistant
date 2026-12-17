import type { TechnicalAnalysisKey } from "./analysis-confirmation";

/** GLM-5 长任务的推理也占用请求时间。只调整本次调用，不改保存的设置。 */
export function tenderTimeoutMs({
  model,
  timeoutMs,
}: {
  model: string;
  timeoutMs: number;
}) {
  return /^glm-5/i.test(model) ? Math.max(timeoutMs, 180_000) : timeoutMs;
}

export const findingGroups = {
  否决风险: null,
  强制要求: null,
  疑点: null,
  采购需求: null,
  资格商务: null,
  合同履约: null,
  投标策略: null,
  技术评分: "techRequirements",
  编制要求: "responseFileRequirements",
  交付服务: "deliveryAndServiceRequirements",
  项目信息: "projectInfo",
  项目概述: "projectOverview",
  甲方信息: "partAInfo",
} as const satisfies Record<string, TechnicalAnalysisKey | null>;
export type FindingGroup = keyof typeof findingGroups;
export interface TenderFinding {
  group: FindingGroup;
  label: string;
  quote: string;
  action: string;
  location: string;
  fileId: string;
  generation: number;
  ordinal: number;
  row?: number;
  points?: number;
  automatic?: "已匹配" | "已补入";
  keepPending?: boolean;
  status: "待核对" | "已核对" | "不适用" | "已采纳";
}
export interface TenderReport {
  id: string;
  scope: number;
  model: string;
  createdAt: string;
  calls: number;
  reused: number;
  excluded: number;
  rejected: number;
  segments: number;
  warnings: string[];
  findings: TenderFinding[];
}
export interface ReviewFinding {
  scope: number;
  reportId: string;
  index: number;
  status: TenderFinding["status"] | "撤销补入";
  resultVersion?: number;
}
