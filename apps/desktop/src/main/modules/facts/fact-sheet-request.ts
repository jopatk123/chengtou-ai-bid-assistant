import type {
  FactMissingStrategy,
  FactSourceKind,
  FactSourceRef,
  FactValueStrategy,
  SaveFactSheetRequest,
} from "@chengtou/contracts";

const MAX_GROUPS = 50;
const MAX_ITEMS = 500;
const MAX_TITLE_LENGTH = 40;
const MAX_LABEL_LENGTH = 60;
const MAX_VALUE_LENGTH = 4000;
const MAX_NOTE_LENGTH = 200;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** 事实表容量上限；起草采用在合并候选时据此提前停止。 */
export const FACT_SHEET_LIMITS = {
  groups: MAX_GROUPS,
  items: MAX_ITEMS,
} as const;

const MISSING_STRATEGIES: readonly FactMissingStrategy[] = [
  "fabricate",
  "omit",
  "placeholder",
];
const VALUE_STRATEGIES: readonly FactValueStrategy[] = [
  "inherit",
  ...MISSING_STRATEGIES,
];
const SOURCE_KINDS: readonly FactSourceKind[] = [
  "credential",
  "tender",
  "knowledge",
  "user",
  "ai",
];

export interface NormalizedFactSheetRequest {
  expectedVersion: number;
  /** `null` 表示沿用当前项目默认缺值方式。 */
  defaultStrategy: FactMissingStrategy | null;
  groups: { id: string; title: string; sortOrder: number }[];
  items: {
    id: string;
    groupId: string;
    label: string;
    value: string | null;
    valueStrategy: FactValueStrategy;
    sourceKind: FactSourceKind;
    sourceRef: FactSourceRef;
    sortOrder: number;
  }[];
}

function requiredText(
  value: unknown,
  max: number,
  emptyMessage: string,
  tooLongMessage: string,
) {
  if (typeof value !== "string" || !value.trim()) throw new Error(emptyMessage);
  const text = value.trim();
  if (text.length > max) throw new Error(tooLongMessage);
  return text;
}

function optionalText(value: unknown, max: number) {
  if (typeof value !== "string") throw new Error("事实取值无效。");
  const text = value.trim();
  if (text.length > max) throw new Error(`事实取值请控制在 ${max} 个字符内。`);
  return text || null;
}

function identifier(value: unknown, message: string) {
  if (typeof value !== "string" || !ID_PATTERN.test(value))
    throw new Error(message);
  return value;
}

function nonNegativeInteger(value: unknown, message: string) {
  if (!Number.isSafeInteger(value) || Number(value) < 0)
    throw new Error(message);
  return Number(value);
}

function sourceBlock(value: unknown): FactSourceRef["block"] {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("事实来源定位无效。");
  const { fileId, generation, ordinal, row, label } = value as Record<
    string,
    unknown
  >;
  const block = {
    fileId: requiredText(
      fileId,
      128,
      "事实来源定位无效。",
      "事实来源定位无效。",
    ),
    generation: nonNegativeInteger(generation, "事实来源定位无效。"),
    ordinal: nonNegativeInteger(ordinal, "事实来源定位无效。"),
    ...(row !== undefined && {
      row: nonNegativeInteger(row, "事实来源定位无效。"),
    }),
    label: requiredText(
      label,
      MAX_NOTE_LENGTH,
      "事实来源定位无效。",
      `事实来源定位标签请控制在 ${MAX_NOTE_LENGTH} 个字符内。`,
    ),
  };
  return block;
}

function sourceRef(value: unknown): FactSourceRef {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new Error("事实来源无效。");
  const { note, block } = value as { note?: unknown; block?: unknown };
  // 键顺序固定，保存时按同一顺序比较来源是否变化。
  const ref: FactSourceRef = {};
  if (note !== undefined)
    ref.note = requiredText(
      note,
      MAX_NOTE_LENGTH,
      "事实来源说明不能为空。",
      `事实来源说明请控制在 ${MAX_NOTE_LENGTH} 个字符内。`,
    );
  if (block !== undefined) ref.block = sourceBlock(block);
  if (ref.note === undefined && ref.block === undefined)
    throw new Error("事实条目须标明来源。");
  return ref;
}

/** 校验并规整事实表保存请求；顺序以数组位置为准。 */
export function normalizeFactSheetRequest(
  request: SaveFactSheetRequest,
): NormalizedFactSheetRequest {
  if (typeof request !== "object" || request === null)
    throw new Error("事实表保存请求无效。");
  const { expectedVersion, defaultStrategy, groups, items } = request;
  if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)
    throw new Error("事实表保存请求无效。");
  if (
    defaultStrategy !== undefined &&
    !MISSING_STRATEGIES.includes(defaultStrategy)
  )
    throw new Error("缺值方式无效。");
  if (!Array.isArray(groups) || !Array.isArray(items))
    throw new Error("事实表保存请求无效。");
  if (groups.length > MAX_GROUPS) throw new Error("事实分组过多。");
  if (items.length > MAX_ITEMS) throw new Error("事实条目过多。");

  const groupIds = new Set<string>();
  const normalizedGroups = groups.map((group, sortOrder) => {
    const id = identifier(group?.id, "事实分组标识无效。");
    if (groupIds.has(id)) throw new Error("事实分组标识重复。");
    groupIds.add(id);
    return {
      id,
      title: requiredText(
        group?.title,
        MAX_TITLE_LENGTH,
        "事实分组标题不能为空。",
        `事实分组标题请控制在 ${MAX_TITLE_LENGTH} 个字符内。`,
      ),
      sortOrder,
    };
  });

  const itemIds = new Set<string>();
  const normalizedItems = items.map((item, sortOrder) => {
    const id = identifier(item?.id, "事实条目标识无效。");
    if (itemIds.has(id)) throw new Error("事实条目标识重复。");
    itemIds.add(id);
    const groupId = identifier(item?.groupId, "事实条目引用了不存在的分组。");
    if (!groupIds.has(groupId)) throw new Error("事实条目引用了不存在的分组。");
    if (!VALUE_STRATEGIES.includes(item.valueStrategy))
      throw new Error("事实缺值方式无效。");
    if (!SOURCE_KINDS.includes(item.sourceKind))
      throw new Error("事实来源类型无效。");
    return {
      id,
      groupId,
      label: requiredText(
        item?.label,
        MAX_LABEL_LENGTH,
        "事实条目名称不能为空。",
        `事实条目名称请控制在 ${MAX_LABEL_LENGTH} 个字符内。`,
      ),
      value:
        item.value === null ? null : optionalText(item.value, MAX_VALUE_LENGTH),
      valueStrategy: item.valueStrategy,
      sourceKind: item.sourceKind,
      sourceRef: sourceRef(item?.sourceRef),
      sortOrder,
    };
  });

  return {
    expectedVersion,
    defaultStrategy: defaultStrategy ?? null,
    groups: normalizedGroups,
    items: normalizedItems,
  };
}
