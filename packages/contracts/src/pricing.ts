/**
 * 报价（M2-03-01/02）。
 *
 * 报价数字与大写金额属有法律效力的取值，一律由人工录入；程序只负责十进制
 * 计算、分项合计、中文大写生成和大小写一致性校验。AI 可以建议分项名称等
 * 非数字内容，但不替用户确认报价。
 */

export type PricingItemSource = "user" | "tender" | "ai";

export interface PricingItem {
  id: string;
  name: string;
  spec: string | null;
  unit: string | null;
  /** 十进制字符串，人工录入；未填为 null。 */
  quantity: string | null;
  /** 十进制字符串，人工录入；未填为 null。 */
  unitPrice: string | null;
  /** 程序按「数量 × 单价」四舍五入到分算出，不接收人工或模型写入。 */
  amountFen: number | null;
  sortOrder: number;
  source: PricingItemSource;
}

export interface PricingSummary {
  /** 分项金额合计（分），由程序计算。 */
  totalFen: number;
  /** 由 totalFen 生成的中文大写金额。 */
  totalCn: string;
  currency: string;
  taxNote: string | null;
  /** 人工填写的申报总价（分），用于和计算结果核对差额。 */
  declaredTotalFen: number | null;
  /** 人工填写（或样表上）的大写金额，用于大小写一致性校验。 */
  declaredTotalCn: string | null;
  confirmedByUser: boolean;
}

export type PricingIssueKind =
  | "empty_items"
  | "invalid_quantity"
  | "invalid_unit_price"
  | "missing_amount"
  | "declared_total_mismatch"
  | "declared_cn_mismatch"
  | "construction_boq_mismatch";

export interface PricingIssue {
  kind: PricingIssueKind;
  /** 与某个分项有关时给出 id，界面可直接定位。 */
  fieldId?: string;
  message: string;
  /** 申报总价与计算结果的差额（分），仅 declared_total_mismatch 有。 */
  differenceFen?: number;
}

export interface PricingState {
  items: PricingItem[];
  summary: PricingSummary;
  issues: PricingIssue[];
  canConfirm: boolean;
}

/** 新增或编辑分项；id 为空表示新增。金额由程序算，不在输入里。 */
export interface PricingItemInput {
  id?: string | null;
  name: string;
  spec?: string | null;
  unit?: string | null;
  quantity?: string | null;
  unitPrice?: string | null;
  source?: PricingItemSource;
}

/** 申报总价、样表大写与含税说明；字符串传空表示清空。 */
export interface PricingDeclaredInput {
  declaredTotal?: string | null;
  declaredTotalCn?: string | null;
  taxNote?: string | null;
}

/* ---------------------------------------------------------------- 金额工具 */

const DIGITS = "零壹贰叁肆伍陆柒捌玖";
const PLACE_UNITS = ["", "拾", "佰", "仟"];
const GROUP_UNITS = ["", "万", "亿", "兆"];
const MAX_DECIMAL_SCALE = 6;
const MAX_DECIMAL_DIGITS = 18;

/** 十进制字符串转整数化表示（所有有效数字 + 小数位数），非法或空返回 null。 */
export function parseDecimalString(value: string | null | undefined): {
  units: bigint;
  scale: number;
} | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  const match = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(text);
  if (!match) return null;
  const whole = match[1].replace(/,/g, "").replace(/^0+(?=\d)/, "");
  const fraction = match[2] ?? "";
  const digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, "");
  if (digits.length > MAX_DECIMAL_DIGITS || fraction.length > MAX_DECIMAL_SCALE)
    return null;
  return { units: BigInt(digits || "0"), scale: fraction.length };
}

function halfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator * 2n + denominator) / (denominator * 2n);
}

function toSafeFen(value: bigint): number | null {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(value);
}

/** 十进制金额字符串转分（四舍五入到分）。 */
export function decimalToFen(value: string | null | undefined): number | null {
  const parsed = parseDecimalString(value);
  if (!parsed) return null;
  const denominator = 10n ** BigInt(parsed.scale);
  return toSafeFen(halfUp(parsed.units * 100n, denominator));
}

/** 数量 × 单价，四舍五入到分；任一输入非法或结果溢出返回 null。 */
export function multiplyToFen(
  quantity: string | null | undefined,
  unitPrice: string | null | undefined,
): number | null {
  const q = parseDecimalString(quantity);
  const p = parseDecimalString(unitPrice);
  if (!q || !p) return null;
  const denominator = 10n ** BigInt(q.scale + p.scale);
  return toSafeFen(halfUp(q.units * p.units * 100n, denominator));
}

/** 分值转固定两位小写的「元」字符串，仅供展示。 */
export function formatFen(fen: number | null): string {
  if (fen === null || !Number.isSafeInteger(fen)) return "";
  const sign = fen < 0 ? "-" : "";
  const value = Math.abs(fen);
  return `${sign}${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;
}

function groupText(value: number): string {
  let out = "";
  let pendingZero = false;
  for (let place = 3; place >= 0; place--) {
    const digit = Math.floor(value / 10 ** place) % 10;
    if (digit === 0) {
      if (out) pendingZero = true;
    } else {
      if (pendingZero) {
        out += "零";
        pendingZero = false;
      }
      out += DIGITS[digit] + PLACE_UNITS[place];
    }
  }
  return out;
}

function integerPart(yuan: number): string {
  if (yuan === 0) return "";
  const groups: number[] = [];
  let rest = yuan;
  while (rest > 0) {
    groups.push(rest % 10000);
    rest = Math.floor(rest / 10000);
  }
  if (groups.length > GROUP_UNITS.length)
    throw new Error("金额超出中文大写支持范围");
  let out = "";
  let gap = false;
  for (let index = groups.length - 1; index >= 0; index--) {
    const group = groups[index];
    if (group === 0) {
      gap = true;
      continue;
    }
    if (out && (gap || (index < groups.length - 1 && group < 1000)))
      out += "零";
    out += groupText(group) + GROUP_UNITS[index];
    gap = false;
  }
  return out;
}

/** 分值转人民币中文大写；fen 必须是非负安全整数。 */
export function toChineseAmount(fen: number): string {
  if (!Number.isSafeInteger(fen) || fen < 0)
    throw new Error("金额不是合法的分值");
  const jiao = Math.floor((fen % 100) / 10);
  const cent = fen % 10;
  let out = integerPart(Math.floor(fen / 100));
  out = out ? `${out}元` : "零元";
  if (jiao) out += DIGITS[jiao] + "角";
  else if (cent) out += "零";
  if (cent) out += DIGITS[cent] + "分";
  if (!jiao && !cent) out += "整";
  return out;
}

const CN_EQUIVALENTS: Record<string, string> = {
  圓: "元",
  圆: "元",
  正: "整",
  〇: "零",
  貳: "贰",
  叄: "叁",
  參: "叁",
  陸: "陆",
  萬: "万",
  億: "亿",
  貮: "贰",
  弍: "贰",
};

/** 归一人工填写的大写金额，便于与程序生成值比较。 */
export function normalizeChineseAmount(
  value: string | null | undefined,
): string {
  if (!value) return "";
  return Array.from(value.replace(/\s/gu, "").replace(/^人民币/u, ""))
    .map((char) => CN_EQUIVALENTS[char] ?? char)
    .join("");
}

/** 人工填写的大写金额与程序值是否一致；未提供大写时不构成不一致。 */
export function chineseAmountMatchesFen(
  fen: number,
  text: string | null | undefined,
): boolean {
  const normalized = normalizeChineseAmount(text);
  if (!text?.trim()) return true;
  return normalized === normalizeChineseAmount(toChineseAmount(fen));
}
