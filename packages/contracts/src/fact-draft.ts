import type { FactMissingStrategy, FactSheet } from "./facts";
import type { TextModelFailure } from "./text-model-settings";

/**
 * 事实起草（FR-FCT-02、FR-FCT-04）：自动整理仅写入草稿，人工确认后生效。
 */
export type FactDraftRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "input_changed";

export type FactDraftRunFailure =
  | { phase: "transport"; reason: TextModelFailure; httpStatus?: number }
  | {
      phase: "output";
      reason:
        "schema" | "size" | "limit" | "credential_echo" | "sensitive_output";
    };

export interface FactDraftRunSummary {
  id: string;
  status: FactDraftRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  failure?: FactDraftRunFailure;
}

export interface FactDraftCandidate {
  groupTitle: string;
  label: string;
  category: string;
  /** 程序按缺值方式处理后的取值；`null` 为缺值。 */
  value: string | null;
  /** `credential` 来自资信摘要，`knowledge` 来自知识片段，`tender` 来自招标原文，`ai` 为补全值。 */
  sourceKind: "tender" | "credential" | "knowledge" | "ai";
  sourceNote: string;
  /** 程序从已发送的知识片段核得，仅供本地采用时登记依赖。 */
  knowledgeRef?: { documentId: string; version: number };
  hardRequirement: boolean;
  /** 起草时生效的缺值方式。 */
  strategy: FactMissingStrategy;
  /** 程序拒绝补全的原因；存在时取值保持缺值。 */
  blockedReason?: string;
}

export interface FactDraftCandidateGroup {
  title: string;
  items: FactDraftCandidate[];
}

/** 只展示经过出站过滤的资料，项目内文档标识不进入提示词。 */
export interface FactDraftLibraryReview {
  company: { name: string } | null;
  certificates: { name: string; category: string | null }[];
  performances: { projectName: string; completedAt: string | null }[];
  knowledge: {
    documentTitle: string;
    heading: string | null;
    text: string;
    location: string;
    documentVersion: number;
  }[];
}

export interface FactDraftState {
  libraryReview?: FactDraftLibraryReview;
  /** 当前起草依据；独立商务标无目录时不要求一级目录确认。 */
  basis: "ready" | "outline_required" | "stale";
  /** 当前依据的指纹；依据未就绪或待复核时为空。 */
  basisKey: string | null;
  /** 已保存的候选是否对应当前依据。 */
  findings: "none" | "current" | "stale";
  latest: FactDraftRunSummary | null;
  draft?: {
    runId: string;
    model: string;
    draftedAt: string;
    groups: FactDraftCandidateGroup[];
  };
  /** 材料中因含证件号、联系方式或财务信息而被排除的条目数。 */
  excludedSensitive: number;
  /** 本次材料实际带上的资信库摘要条数，供发送前说明。 */
  librarySummary: {
    company: boolean;
    certificates: number;
    performances: number;
  };
}

export interface RunFactDraftRequest {
  runId: string;
  /** 读取时返回的依据指纹；解析、缺值方式或目录（如有）变化后与请求不一致即拒绝发送。 */
  reviewKey: string;
  settingsRevision: string;
}

export type RunFactDraftResult =
  | { status: "stored"; run: FactDraftRunSummary }
  | {
      status:
        | "input_changed"
        | "settings_changed"
        | "model_unavailable"
        | "already_running"
        | "invalid_request"
        | "request_limit"
        | "sensitive_material"
        | "outline_required";
    };

export interface AdoptFactDraftRequest {
  runId: string;
  /** 采用时的事实表版本；与当前版本不符即返回冲突。 */
  expectedVersion: number;
  /** 自动整理时分流人员、报价和服务期限。 */
  organize?: boolean;
  /** 省略时采用全部候选。 */
  items?: { groupTitle: string; label: string }[];
}

export type AdoptFactDraftResult =
  | {
      status: "adopted";
      sheet: FactSheet;
      /** 新增的条目数。 */
      added: number;
      /** 补全原有缺值条目的数量。 */
      filled: number;
      /** 已有取值或重复而未采用的候选数。 */
      skipped: number;
    }
  | { status: "conflict"; sheet: FactSheet }
  | { status: "input_changed" | "not_found" };

export interface FactDraftTask extends FactDraftRunSummary {
  projectId: string;
  projectName: string;
  /** 记录已从任务列表清理；原记录保留，供事实追溯。 */
  dismissedAt?: string;
}
