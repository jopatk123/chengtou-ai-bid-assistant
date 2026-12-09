import { useQuery } from "@tanstack/react-query";
import { dataSource } from "./dataSource";
import type { Provenance } from "./viewModels";

export type FigureGeneration = "ai_image" | "mermaid";
export type FigureSize = "square" | "wide" | "tall" | "panorama";
export type AssetStatus = "pending" | "ready" | "failed";

/**
 * 受限 HTML 正文解析后的顶层块（功能需求 §5.7.1 正文格式）。
 * 渲染层只展示块结构，不直接注入 HTML。
 */
export type ContentBlock =
  | { kind: "p"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; caption: string; head: string[]; rows: string[][] }
  | {
      kind: "figure";
      assetId: string;
      caption: string;
      generation: FigureGeneration;
      size: FigureSize;
      status: AssetStatus;
      prompt: string;
    };

/** 写作计划（FR-WRT-01）。 */
export type WritingPlan = {
  focus: string[];
  targetWords: number;
  knowledgeRefs: string[];
  needsTable: boolean;
  figureFit: "high" | "medium" | "low";
};

export type ChapterDependency = {
  kind: "score" | "fact" | "knowledge" | "analysis";
  label: string;
  version: string;
  changed?: boolean;
};

export type ChapterVersion = {
  id: string;
  label: string;
  at: string;
  words: number;
  current?: boolean;
};

/** AI 重写与手工修改冲突时保留的候选（FR-WRT-05）。 */
export type ChapterCandidate = {
  words: number;
  reason: string;
  blocks: ContentBlock[];
  provenance: Provenance;
};

export type Chapter = {
  nodeId: string;
  words: number;
  blocks: ContentBlock[];
  plan?: WritingPlan;
  candidate?: ChapterCandidate;
  staleReasons?: string[];
  error?: string;
  provenance?: Provenance;
  savedAt?: string;
  dependencies: ChapterDependency[];
  versions: ChapterVersion[];
};

/** 全文一致性台账中的冲突（FR-WRT-08）。 */
export type ConsistencyIssue = {
  id: string;
  subject: string;
  detail: string;
  nodeIds: string[];
};

export type FigureAsset = {
  id: string;
  caption: string;
  nodeId: string;
  generation: FigureGeneration;
  size: FigureSize;
  status: AssetStatus;
  model?: string;
  error?: string;
};

export type WritingOverview = {
  checkedAt?: string;
  consistency: ConsistencyIssue[];
  assets: FigureAsset[];
};

export function useChapter(projectId: string, nodeId: string | undefined) {
  return useQuery({
    queryKey: ["chapter", projectId, nodeId],
    queryFn: async () => (await dataSource()).getChapter(projectId, nodeId!),
    enabled: Boolean(nodeId),
  });
}

export function useWritingOverview(projectId: string) {
  return useQuery({
    queryKey: ["writingOverview", projectId],
    queryFn: async () => (await dataSource()).getWritingOverview(projectId),
  });
}
