import type { FactMissingStrategy, FactSourceKind } from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";
import type { Provenance, SourceTarget } from "./viewModels";

/** 每条事实标明来源（FR-FCT-02）；`ai` 为 AI 补全值，须醒目标记并经核实。 */
export type FactSource = FactSourceKind;

/** 缺值方式（FR-FCT-04）：合理补全、笼统承诺、留占位。 */
export type MissingStrategy = FactMissingStrategy;

/** 演示数据的分组键；真实事实表的分组由 `fact_group` 保存，页面在 M1-04-05 改用契约模型。 */
export type DemoFactGroup =
  "company" | "people" | "schedule" | "equipment" | "technology" | "commitment";

export type DemoFactItem = {
  id: string;
  group: DemoFactGroup;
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

export type DemoFactSheet = {
  defaultStrategy: MissingStrategy;
  items: DemoFactItem[];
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
