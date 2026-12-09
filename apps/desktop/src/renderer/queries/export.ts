import type { StepKey } from "@chengtou/contracts";
import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";

export type ExportKind = "draft" | "final";

/**
 * 预检问题按功能需求 §5.9「预检与导出行为」归类：
 * `always` 草稿与定稿都阻止；`final` 草稿保留占位并列入清单、定稿阻止；`never` 只记入清单。
 */
export type BlockingRule = "always" | "final" | "never";

export type PrecheckIssue = {
  id: string;
  category: string;
  message: string;
  blocks: BlockingRule;
  step: StepKey;
  nodeId?: string;
};

export type Precheck = {
  snapshotId: string;
  checkedAt: string;
  issues: PrecheckIssue[];
};

export type ExportRecord = {
  id: string;
  kind: ExportKind;
  snapshotId: string;
  status: "succeeded" | "failed";
  startedAt: string;
  /** 是否为当前项目版本的快照；较早版本的导出不改变步骤状态。 */
  current: boolean;
  fileName?: string;
  words?: number;
  placeholders?: number;
  warnings?: number;
  pageStatus?: "pending_update" | "measured";
  pages?: number;
  error?: string;
};

/** 页码路线由阶段 0 V0-1 决定；未定论前导出入口说明待定。 */
export type TocRoute = "field_update" | "backfill" | "undecided";

export type ExportState = {
  styleTemplate: string;
  tocRoute: TocRoute;
  precheck?: Precheck;
  records: ExportRecord[];
};

export function useExportState(projectId: string) {
  return useQuery({
    queryKey: ["export", projectId],
    queryFn: async () => (await dataSource()).getExportState(projectId),
  });
}
