import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";
import type { Provenance, SourceTarget } from "./viewModels";

export type FactGroup =
  "company" | "people" | "schedule" | "equipment" | "technology" | "commitment";

/** 每条事实标明来源（FR-FCT-02）；`ai` 为 AI 补全值，须醒目标记并经核实。 */
export type FactSource = "library" | "tender" | "knowledge" | "user" | "ai";

/** 缺值方式（FR-FCT-04）：合理补全、笼统承诺、留占位。 */
export type MissingStrategy = "fabricate" | "omit" | "placeholder";

export type FactItem = {
  id: string;
  group: FactGroup;
  name: string;
  /** `null` 表示缺值且按「留占位」处理，展示为【待填写】。 */
  value: string | null;
  source: FactSource;
  sourceNote?: string;
  sourceRef?: SourceTarget;
  /** 单条覆盖项目默认的缺值方式（FR-FCT-05）。 */
  strategy?: MissingStrategy;
  verified?: boolean;
  /** 引用该事实的目录节点（FR-FCT-07）。 */
  referencedBy: string[];
  changedAt?: string;
};

export type FactSheet = {
  defaultStrategy: MissingStrategy;
  items: FactItem[];
  provenance?: Provenance;
  confirmedAt?: string;
};

export const PLACEHOLDER = "【待填写】";

export function useFacts(projectId: string) {
  return useQuery({
    queryKey: ["facts", projectId],
    queryFn: async () => (await dataSource()).getFacts(projectId),
  });
}
