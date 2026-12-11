import type { AddendumChangeKind, AddendumSourceRef } from "./addendum";
import type { TextModelFailure } from "./text-model-settings";

/**
 * 补遗冲突的模型补充识别（FR-IMP-07）：本地规则只认条款号和改动关键词，
 * 模型补充识别既无条款号也无关键词的补遗块，并为本地规则没定位到原文的条款补充原文出处。
 * 判定口径见 `docs/02-架构与技术路线.md` §7.3.2。
 */
export type SourceConflictModelRunStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted"
  | "input_changed";

export type SourceConflictModelRunFailure =
  | { phase: "transport"; reason: TextModelFailure; httpStatus?: number }
  | {
      phase: "output";
      reason:
        | "schema"
        | "size"
        | "limit"
        | "addendum"
        | "original"
        | "credential_echo"
        | "sensitive_output";
    };

export interface SourceConflictModelRunSummary {
  id: string;
  status: SourceConflictModelRunStatus;
  startedAt: string;
  finishedAt?: string;
  model: string;
  elapsedMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  failure?: SourceConflictModelRunFailure;
}

/** 一条由模型补充识别的条款；正文与出处由程序按材料还原，模型不写内容。 */
export interface SourceConflictModelFinding {
  /** 补遗块的稳定编号「文件:代次:块号」。 */
  key: string;
  kind: AddendumChangeKind;
  /** 模型在候选原文里定位到的出处；没有可对应的原文时为空。 */
  original?: AddendumSourceRef;
}

/** 不能发起识别的原因：没有已转换的源文件、没有补遗文件，或没有需要模型补充的块。 */
export type SourceConflictModelBlocker =
  "sources_required" | "no_addenda" | "nothing_to_review";

export interface SourceConflictModelState {
  basis: "ready" | SourceConflictModelBlocker;
  /** 当前依据的指纹；依据不齐时为空。 */
  basisKey: string | null;
  /** 已保存的识别结果是否对应当前依据。 */
  findings: "none" | "current" | "stale";
  latest: SourceConflictModelRunSummary | null;
  /** 最近一次完成且仍对应当前依据的识别结果。 */
  identified: SourceConflictModelFinding[];
  /** 需要模型补充识别的补遗块数。 */
  reviewBlocks: number;
  /** 材料里因含证件号、联系方式或财务标注而未送模型识别的块数。 */
  excludedSensitive: number;
}

export interface SourceConflictModelMaterialBlock {
  /** 材料里的别名；真实文件与块号只留在本机。 */
  id: string;
  text: string;
}

export interface SourceConflictModelAddendumBlock extends SourceConflictModelMaterialBlock {
  /** 本地规则已识别的改动类型；程序未识别时为空。 */
  knownKind: AddendumChangeKind | null;
  /** 本地规则识别到的条款号；没有时为空。 */
  knownClause: string | null;
}

export interface SourceConflictModelMaterialData {
  version: "source-conflict-material:v1";
  addenda: SourceConflictModelAddendumBlock[];
  originals: SourceConflictModelMaterialBlock[];
}

/** 本机材料核对；出处只留在本机，发送给模型的只有别名。 */
export type SourceConflictModelMaterialReview =
  | { status: "blocked"; reason: SourceConflictModelBlocker }
  | {
      status: "ready";
      data: SourceConflictModelMaterialData;
      reviewKey: string;
      materialBytes: number;
      /** 送检的补遗块与候选原文块的本机出处。 */
      sources: {
        addenda: { id: string; source: AddendumSourceRef }[];
        originals: { id: string; source: AddendumSourceRef }[];
      };
    };

export interface RunSourceConflictModelRequest {
  runId: string;
  /** 读取时返回的依据指纹；源文件代次或角色变化后与请求不一致即拒绝发送。 */
  reviewKey: string;
  settingsRevision: string;
}

export type RunSourceConflictModelResult =
  | { status: "stored"; run: SourceConflictModelRunSummary }
  | {
      status:
        | "input_changed"
        | "settings_changed"
        | "model_unavailable"
        | "already_running"
        | "invalid_request"
        | "request_limit"
        | "sensitive_material"
        | SourceConflictModelBlocker;
    };

export interface SourceConflictModelTask extends SourceConflictModelRunSummary {
  projectId: string;
  projectName: string;
  /** 记录已从任务列表清理；原记录保留，供导入步骤追溯。 */
  dismissedAt?: string;
}
