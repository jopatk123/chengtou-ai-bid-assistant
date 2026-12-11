/** 补遗或澄清条款相对原文的改动类型（功能需求 FR-IMP-07）。 */
export const ADDENDUM_CHANGE_KINDS = ["modify", "add", "repeal"] as const;
export type AddendumChangeKind = (typeof ADDENDUM_CHANGE_KINDS)[number];

/** 用户对一条补遗条款的决议：以补遗为准，或保留原文。 */
export const ADDENDUM_DECISIONS = ["adopt_revised", "keep_original"] as const;
export type AddendumDecisionKind = (typeof ADDENDUM_DECISIONS)[number];

/** 条款在原文中的出处。 */
export interface AddendumSourceRef {
  fileId: string;
  generation: number;
  ordinal: number;
  label: string;
}

/** 一条待确认的补遗或澄清条款。 */
export interface AddendumConflict {
  /** 稳定编号「文件:代次:块号」；文件代次或角色变化后须重新确认。 */
  key: string;
  kind: AddendumChangeKind;
  /** 识别来源：本地规则，或模型补充识别（识别或原文定位由模型补充）。 */
  origin: "rule" | "model";
  /** 补遗条款引用的原文条款号；未定位到原文条款时为空。 */
  clause?: string;
  /** 补遗条款正文。 */
  change: string;
  /** 补遗条款出处。 */
  revised: AddendumSourceRef;
  /** 定位到的原文条款出处。 */
  original?: AddendumSourceRef;
  decision: AddendumDecisionKind | "pending";
}

/** 锁定工作范围时固化进快照的补遗决议。 */
export interface AddendumDecisionRecord {
  key: string;
  decision: AddendumDecisionKind;
}
