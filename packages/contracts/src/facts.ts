export const FACT_SHEET_LIMITS = {
  groups: 50,
  items: 500,
  title: 40,
  label: 60,
  value: 4000,
  note: 200,
} as const;

/** 事实来源（FR-FCT-02）；`ai` 为 AI 补全值，须经人工核实。 */
export type FactSourceKind =
  "credential" | "tender" | "knowledge" | "user" | "ai";

/** 项目默认缺值方式（FR-FCT-04）。 */
export type FactMissingStrategy = "fabricate" | "omit" | "placeholder";

/** 留占位方式下缺值统一写入的标记；它不是可引用的取值。 */
export const FACT_PLACEHOLDER = "【待填写】";

export function hasFactValue(value: string | null): value is string {
  return !!value?.trim() && value.trim() !== FACT_PLACEHOLDER;
}

/** 单条缺值方式；`inherit` 表示沿用项目默认（FR-FCT-05）。 */
export type FactValueStrategy = "inherit" | FactMissingStrategy;

export type FactItemStatus = "draft" | "confirmed" | "stale";

/** 招标原文定位，字段与解析结果的出处一致。 */
export interface FactSourceBlock {
  fileId: string;
  generation: number;
  ordinal: number;
  row?: number;
  label: string;
}

/** 事实来源说明或原文定位，两者至少给出一项。 */
export interface FactSourceRef {
  note?: string;
  block?: FactSourceBlock;
}

export interface FactGroup {
  id: string;
  title: string;
  sortOrder: number;
  version: number;
  updatedAt: string;
}

export interface FactItem {
  id: string;
  groupId: string;
  label: string;
  /** `null` 表示缺值，按缺值方式处理。 */
  value: string | null;
  valueStrategy: FactValueStrategy;
  sourceKind: FactSourceKind;
  sourceRef: FactSourceRef;
  status: FactItemStatus;
  sortOrder: number;
  version: number;
  /** 人工核实 AI 补全值时对应的条目版本；未核实为 `null`。 */
  verifiedVersion: number | null;
  verifiedAt: string | null;
  updatedAt: string;
}

/**
 * AI 补全值是否还未经人工核实：只有 `ai` 来源需要核实，
 * 核实之后内容再变（版本递增）即重新待核实。
 */
export function factNeedsVerification(
  item: Pick<FactItem, "sourceKind" | "version" | "verifiedVersion">,
): boolean {
  return item.sourceKind === "ai" && item.verifiedVersion !== item.version;
}

export function factPendingReview(
  item: FactItem,
  defaultStrategy: FactMissingStrategy,
) {
  if (hasFactValue(item.value)) return factNeedsVerification(item);
  return (
    (item.valueStrategy === "inherit"
      ? defaultStrategy
      : item.valueStrategy) === "placeholder"
  );
}

export interface FactSheet {
  /** 表版本，从 0 起；每次内容变化递增。 */
  version: number;
  defaultStrategy: FactMissingStrategy;
  /** 按展示顺序返回。 */
  groups: FactGroup[];
  /** 按展示顺序返回。 */
  items: FactItem[];
  /** 最近一次确认所对应的表版本；从未确认为 `null`。 */
  confirmedVersion: number | null;
  confirmedAt: string | null;
  /** 确认过之后表又变了，需要重新确认。 */
  needsReview: boolean;
}

export interface SaveFactSheetRequest {
  expectedVersion: number;
  /** 省略时沿用当前项目默认缺值方式。 */
  defaultStrategy?: FactMissingStrategy;
  /** 按展示顺序给出，数组位置即 `sortOrder`。 */
  groups: { id: string; title: string }[];
  /** 按展示顺序给出，数组位置即 `sortOrder`。 */
  items: {
    id: string;
    groupId: string;
    label: string;
    value: string | null;
    valueStrategy: FactValueStrategy;
    sourceKind: FactSourceKind;
    sourceRef: FactSourceRef;
  }[];
}

export interface ConfirmFactSheetRequest {
  expectedVersion: number;
}

export type SaveFactSheetResult =
  | { status: "saved"; sheet: FactSheet }
  | { status: "conflict"; sheet: FactSheet };

export type ConfirmFactSheetResult =
  | { status: "confirmed"; sheet: FactSheet }
  | { status: "conflict"; sheet: FactSheet };

export interface VerifyFactItemsRequest {
  expectedVersion: number;
  /** 本次核实的 AI 补全条目编号。 */
  itemIds: string[];
}

export type VerifyFactItemsResult =
  | { status: "verified"; sheet: FactSheet }
  | { status: "conflict"; sheet: FactSheet };

/** 引用某条事实的已采用正文（FR-FCT-07）。 */
export interface FactReference {
  chapterId: string;
  /** 当前写作目录中的编号与标题；该章节已不在目录里时为 `null`。 */
  chapterLabel: string | null;
  /** 采用时的事实版本已不是当前版本，该正文待复核。 */
  needsReview: boolean;
}

/** 按事实条目编号给出引用它的章节；商务字段随 M2 模版落地后并入。 */
export type FactReferences = Record<string, FactReference[]>;
