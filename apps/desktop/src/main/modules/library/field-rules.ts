/** 资料库请求校验共用的字段规则；各请求模块只组合，不重复实现。 */

export const MAX_NAME_LENGTH = 200;
export const MAX_FIELD_LENGTH = 500;
export const MAX_LIST_ITEMS = 50;
export const MAX_LIST_ITEM_LENGTH = 100;

export type TextResult =
  | { ok: true; text: string | null }
  | { ok: false; reason: "malformed" | "field_too_long" };

export type NameResult =
  | { ok: true; text: string }
  | { ok: false; reason: "name_required" | "field_too_long" };

export type SensitiveResult =
  | { ok: true; value: string | null | undefined }
  | { ok: false; reason: "malformed" | "field_too_long" | "empty_sensitive" };

export type DateResult =
  | { ok: true; date: string | null }
  | { ok: false; reason: "malformed" | "date_invalid" };

export type NumberResult =
  | { ok: true; value: number | null }
  | { ok: false; reason: "malformed" | "number_invalid" };

export type ListResult =
  | { ok: true; items: string[] }
  | { ok: false; reason: "malformed" | "list_invalid" };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 条目 ID：只接受非空字符串，其余按未找到处理。 */
export function entryId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return id || null;
}

/** 普通字段：空串按未填写处理。 */
export function plainText(value: unknown): TextResult {
  if (value === null) return { ok: true, text: null };
  if (typeof value !== "string") return { ok: false, reason: "malformed" };
  const text = value.trim();
  if (text.length > MAX_FIELD_LENGTH)
    return { ok: false, reason: "field_too_long" };
  return { ok: true, text: text || null };
}

/** 名称字段：必填，且不超过名称长度上限。 */
export function nameText(value: unknown): NameResult {
  if (typeof value !== "string" || !value.trim())
    return { ok: false, reason: "name_required" };
  const text = value.trim();
  if (text.length > MAX_NAME_LENGTH)
    return { ok: false, reason: "field_too_long" };
  return { ok: true, text };
}

/** 敏感字段：省略保留原值，`null` 清除，非空字符串替换。 */
export function sensitiveText(value: unknown): SensitiveResult {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "string") return { ok: false, reason: "malformed" };
  const text = value.trim();
  if (!text) return { ok: false, reason: "empty_sensitive" };
  if (text.length > MAX_FIELD_LENGTH)
    return { ok: false, reason: "field_too_long" };
  return { ok: true, value: text };
}

function isCalendarDate(text: string): boolean {
  const [year, month, day] = text.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** 日期字段：`YYYY-MM-DD` 或未填写。 */
export function dateText(value: unknown): DateResult {
  if (value === null) return { ok: true, date: null };
  if (typeof value !== "string") return { ok: false, reason: "malformed" };
  const text = value.trim();
  if (!text) return { ok: true, date: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !isCalendarDate(text))
    return { ok: false, reason: "date_invalid" };
  return { ok: true, date: text };
}

/** 年月字段：`YYYY-MM` 或未填写。 */
export function yearMonthText(value: unknown): DateResult {
  if (value === null) return { ok: true, date: null };
  if (typeof value !== "string") return { ok: false, reason: "malformed" };
  const text = value.trim();
  if (!text) return { ok: true, date: null };
  const match = /^(\d{4})-(\d{2})$/.exec(text);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12)
    return { ok: false, reason: "date_invalid" };
  return { ok: true, date: text };
}

/** 数值字段：非负有限数或未填写。 */
export function nonNegativeNumber(value: unknown): NumberResult {
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "number") return { ok: false, reason: "malformed" };
  if (!Number.isFinite(value) || value < 0)
    return { ok: false, reason: "number_invalid" };
  return { ok: true, value };
}

/** 字符串列表：去空白、去空项、去重，保持顺序。 */
export function stringList(value: unknown): ListResult {
  if (!Array.isArray(value)) return { ok: false, reason: "malformed" };
  if (value.length > MAX_LIST_ITEMS)
    return { ok: false, reason: "list_invalid" };
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return { ok: false, reason: "malformed" };
    const text = item.trim();
    if (!text) continue;
    if (text.length > MAX_LIST_ITEM_LENGTH)
      return { ok: false, reason: "list_invalid" };
    if (!items.includes(text)) items.push(text);
  }
  return { ok: true, items };
}

/** 图片 ID 列表：只接受非空字符串，去空白、去重并保持顺序；ID 是否存在由写入模块核对。 */
export function assetIdList(value: unknown): ListResult {
  if (!Array.isArray(value)) return { ok: false, reason: "malformed" };
  if (value.length > MAX_LIST_ITEMS)
    return { ok: false, reason: "list_invalid" };
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item.trim())
      return { ok: false, reason: "malformed" };
    const id = item.trim();
    if (!items.includes(id)) items.push(id);
  }
  return { ok: true, items };
}
