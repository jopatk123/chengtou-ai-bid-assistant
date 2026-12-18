/**
 * 规则表（M2-03-03）：评分索引表与偏离表。
 *
 * 行骨架由程序从已确认评分映射与正文推导；叙述格可由 AI 出候选；
 * 页码列不写死数字，导出时写 PAGEREF 域（路线 A）。人工只核对、改格与确认。
 */

export const RULE_TABLE_KEYS = ["score_index", "deviation"] as const;
export type RuleTableKey = (typeof RULE_TABLE_KEYS)[number];

export const RULE_TABLE_STATUSES = ["draft", "confirmed", "stale"] as const;
export type RuleTableStatus = (typeof RULE_TABLE_STATUSES)[number];

/** 内置列：模版推不到表头时用这套。 */
export const SCORE_INDEX_COLUMNS = [
  "scoreName",
  "points",
  "chapterTitle",
  "page",
  "summary",
] as const;

export const DEVIATION_COLUMNS = [
  "requirement",
  "response",
  "conclusion",
  "note",
] as const;

export type ScoreIndexColumn = (typeof SCORE_INDEX_COLUMNS)[number];
export type DeviationColumn = (typeof DEVIATION_COLUMNS)[number];

/** 页码列：导出写 PAGEREF，缓存值待办公软件更新域。 */
export type RulePageRef = {
  kind: "pageref";
  /** 目标章节稳定 ID，须在拟导出范围内。 */
  chapterId: string;
  /** 导出时写入的书签名；编制阶段可空，组装时按快照补齐。 */
  bookmark?: string;
};

export type ScoreIndexRow = {
  id: string;
  scoreId: string;
  scoreName: string;
  points: number;
  chapterId: string | null;
  chapterTitle: string | null;
  page: RulePageRef | null;
  /** AI 或人工填写的响应位置摘要。 */
  summary: string | null;
};

export type DeviationRow = {
  id: string;
  requirement: string;
  response: string | null;
  /** 默认「待复核」，不替用户定偏离结论。 */
  conclusion: string;
  note: string | null;
  /** 来源技术标响应表小节时记下，便于追溯。 */
  sourceSectionId?: string;
};

export type RuleTableConfig = {
  columns: readonly string[];
  /** 列是否来自模版表头；否则为内置列。 */
  source: "builtin" | "template";
};

export type RuleTableResult =
  | { key: "score_index"; rows: ScoreIndexRow[] }
  | { key: "deviation"; rows: DeviationRow[] };

export type RuleTable = {
  id: string;
  chapterNodeId: string;
  tableKey: RuleTableKey;
  config: RuleTableConfig;
  result: RuleTableResult;
  status: RuleTableStatus;
  version: number;
  updatedAt: string;
  /** 上游评分映射或目录变化后待复核；值保留。 */
  needsReview: boolean;
};

export type RuleTableIssueKind =
  | "outline_required"
  | "unmapped_scores"
  | "missing_chapter"
  | "empty_rows"
  | "unconfirmed"
  | "stale";

export type RuleTableIssue = {
  kind: RuleTableIssueKind;
  tableId?: string;
  message: string;
};

export type RuleTablesState = {
  tables: RuleTable[];
  issues: RuleTableIssue[];
  canConfirm: boolean;
  /** 全部已确认且无待复核时为 true，定稿预检用。 */
  allConfirmed: boolean;
  /**
   * 当前是否具备编制或核对规则表的真实依据。
   * 独立商务标没有评分索引 / 偏离对应章节时为 false，不编造技术目录映射，
   * 也不把招标要求断言成不适用。
   */
  available: boolean;
  /** 不可用原因，供回填界面用 unavailable 展示。 */
  unavailable?: string;
};

/** 改某一格；只允许叙述格与偏离结论，程序列改不动。 */
export type UpdateRuleTableCellInput = {
  tableId: string;
  rowId: string;
  column: string;
  value: string | null;
};

export type RuleTableDraftCell = {
  tableId: string;
  rowId: string;
  column: string;
  /** 当前值摘要，便于模型对照。 */
  context: string;
  hint: string;
};

export type RuleTableDraftMaterial = {
  format: "rule-table-draft:v1";
  cells: RuleTableDraftCell[];
};

export type RuleTableDraftMaterialReview = {
  reviewKey: string;
  material: RuleTableDraftMaterial;
  materialJson: string;
  bytes: number;
};

export type RunRuleTableDraftRequest = {
  runId: string;
  reviewKey: string;
  settingsRevision: string;
};

export type RunRuleTableDraftResult =
  | { status: "completed"; applied: number }
  | {
      status:
        | "invalid_request"
        | "stale"
        | "outline_required"
        | "nothing_to_fill"
        | "request_limit"
        | "settings_required"
        | "cancelled"
        | "failed";
      message?: string;
    };

/** 按章节标题判断应编哪类规则表；认不出时返回 null。 */
export function inferRuleTableKey(title: string): RuleTableKey | null {
  const value = title.trim();
  if (/(评分索引|评分对照|评分一览|评标索引)/u.test(value))
    return "score_index";
  if (/(偏离|偏差|差异对照)/u.test(value)) return "deviation";
  return null;
}

export function builtinColumns(key: RuleTableKey): readonly string[] {
  return key === "score_index" ? SCORE_INDEX_COLUMNS : DEVIATION_COLUMNS;
}

/** 人工或 AI 可改的列；其余由程序维护。 */
export function editableRuleColumns(key: RuleTableKey): readonly string[] {
  return key === "score_index"
    ? (["summary"] as const)
    : (["response", "conclusion", "note"] as const);
}
