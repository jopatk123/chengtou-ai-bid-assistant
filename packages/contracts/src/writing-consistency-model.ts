import type { TextModelFailure } from "./text-model-settings";
import type { ConsistencyIssue } from "./writing-consistency";

/**
 * 模型识别正文中的口径冲突（FR-WRT-08）：程序只认「标签：值」式陈述，
 * 散文里的口径由模型补充识别，结果逐条由程序按材料复核后才采用。
 */
export type ConsistencyModelRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "input_changed";

export type ConsistencyModelRunFailure =
  | { phase: "transport"; reason: TextModelFailure; httpStatus?: number }
  | {
      phase: "output";
      reason:
        | "schema"
        | "size"
        | "limit"
        | "chapter"
        | "subject"
        | "credential_echo"
        | "sensitive_output";
    };

export interface ConsistencyModelRunSummary {
  id: string;
  status: ConsistencyModelRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  failure?: ConsistencyModelRunFailure;
}

export interface ConsistencyModelState {
  /** 依据是否就绪：未确认目录、没有可送检的正文，或已就绪。 */
  basis: "outline_required" | "no_sections" | "ready";
  /** 当前依据的指纹；未确认目录或没有可核对的正文时为空。 */
  basisKey: string | null;
  /** 已保存的识别结果是否对应当前依据。 */
  findings: "none" | "current" | "stale";
  latest: ConsistencyModelRunSummary | null;
  /** 最近一次完成且仍对应当前依据的识别结果。 */
  issues: ConsistencyIssue[];
  /** 材料中因含证件号、联系方式或财务标注而未送模型核对的条目数。 */
  excludedSensitive: number;
}

export interface RunConsistencyModelRequest {
  runId: string;
  /** 读取时返回的依据指纹；台账或正文变化后与请求不一致即拒绝发送。 */
  reviewKey: string;
  settingsRevision: string;
}

export type RunConsistencyModelResult =
  | { status: "stored"; run: ConsistencyModelRunSummary }
  | {
      status:
        | "input_changed"
        | "settings_changed"
        | "model_unavailable"
        | "already_running"
        | "invalid_request"
        | "request_limit"
        | "sensitive_material"
        | "outline_required"
        | "no_sections";
    };

export interface ConsistencyModelTask extends ConsistencyModelRunSummary {
  projectId: string;
  projectName: string;
  /** 记录已从任务列表清理；原记录保留，供核对追溯。 */
  dismissedAt?: string;
}
