import type {
  LibraryCertificate,
  LibraryPerformance,
} from "@chengtou/contracts";

/** 商务改值弹窗可从资信库预填的通用文字字段；精确白名单，避免项目名称、投标金额等误配。 */

export type CredentialKind =
  | { source: "certificate"; field: "name" | "number" }
  | {
      source: "performance";
      field: "projectName" | "clientName" | "completedAt" | "amountWan";
    };

export type CertificateRecord = Pick<
  LibraryCertificate,
  "id" | "name" | "number" | "issuer" | "validFrom" | "validUntil"
>;
export type PerformanceRecord = Pick<
  LibraryPerformance,
  "id" | "projectName" | "clientName" | "amountWan" | "completedAt" | "role"
>;

export type CredentialOption = {
  id: string;
  value: string;
  source: string;
  caption: string;
};

const CERT_NUMBER = new Set(["证书编号", "证书号", "资质编号"]);
const CERT_NAME = new Set(["资质名称", "证书名称"]);
const PERF_FIELDS = {
  业绩项目名称: "projectName",
  业绩委托单位: "clientName",
  业绩完工年月: "completedAt",
  业绩合同金额万元: "amountWan",
} as const;

function flattenFieldName(name: string): string {
  return name.normalize("NFKC").replace(/[\s\u3000:：()（）【】[\]·._-]/g, "");
}

export function credentialKind(fieldName: string): CredentialKind | undefined {
  const key = flattenFieldName(fieldName);
  if (CERT_NUMBER.has(key)) return { source: "certificate", field: "number" };
  if (CERT_NAME.has(key)) return { source: "certificate", field: "name" };
  if (!Object.hasOwn(PERF_FIELDS, key)) return undefined;
  const performance = PERF_FIELDS[key as keyof typeof PERF_FIELDS];
  return performance
    ? { source: "performance", field: performance }
    : undefined;
}

export function todayYmd(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function day(value: string | null): string | null {
  const text = value?.trim().slice(0, 10);
  return text && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

/** 排除尚未生效和已过期；无起始视为已生效，无截止视为长期有效。 */
export function isCertificateCurrent(
  certificate: Pick<CertificateRecord, "validFrom" | "validUntil">,
  today: string,
): boolean {
  const from = day(certificate.validFrom);
  const until = day(certificate.validUntil);
  if (from && from > today) return false;
  if (until && until < today) return false;
  return true;
}

function join(parts: (string | null | undefined)[]): string {
  return parts
    .filter((part): part is string => Boolean(part?.trim()))
    .join(" · ");
}

function amountText(value: number): string {
  return Number.isFinite(value) ? String(value) : "";
}

function certificateCaption(
  row: CertificateRecord,
  omit: "name" | "number",
): string {
  return join([
    omit === "name" ? null : row.name,
    omit === "number" ? null : row.number ? `编号 ${row.number}` : null,
    row.issuer,
    row.validFrom ? `自 ${row.validFrom}` : null,
    `至 ${row.validUntil ?? "长期"}`,
  ]);
}

type PerformanceField = Extract<
  CredentialKind,
  { source: "performance" }
>["field"];

function performanceValue(
  field: PerformanceField,
  row: PerformanceRecord,
): string {
  if (field === "amountWan")
    return row.amountWan == null ? "" : amountText(row.amountWan);
  return row[field]?.trim() ?? "";
}

function performanceCaption(
  row: PerformanceRecord,
  omit: PerformanceField,
): string {
  return join([
    omit === "projectName" ? null : row.projectName,
    omit === "clientName" ? null : row.clientName,
    omit === "completedAt" ? null : row.completedAt,
    omit === "amountWan" || row.amountWan == null
      ? null
      : `${amountText(row.amountWan)} 万元`,
    row.role,
  ]);
}

function distinguish(options: CredentialOption[]): CredentialOption[] {
  const totals = new Map<string, number>();
  for (const option of options) {
    const key = `${option.value}\n${option.caption}`;
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return options.map((option) => {
    const key = `${option.value}\n${option.caption}`;
    const total = totals.get(key) ?? 1;
    if (total === 1) return option;
    const index = (seen.get(key) ?? 0) + 1;
    seen.set(key, index);
    return {
      ...option,
      caption: join([option.caption, `第 ${index} 条`]),
    };
  });
}

export function credentialOptions(
  kind: CredentialKind,
  records: {
    certificates?: CertificateRecord[];
    performances?: PerformanceRecord[];
  },
  today = todayYmd(),
): CredentialOption[] {
  if (kind.source === "certificate") {
    const options: CredentialOption[] = [];
    for (const row of records.certificates ?? []) {
      if (!isCertificateCurrent(row, today)) continue;
      const value =
        kind.field === "name" ? row.name.trim() : (row.number?.trim() ?? "");
      if (!value) continue;
      options.push({
        id: row.id,
        value,
        source: "资质证书",
        caption: certificateCaption(row, kind.field),
      });
    }
    return distinguish(options);
  }
  const options: CredentialOption[] = [];
  for (const row of records.performances ?? []) {
    const value = performanceValue(kind.field, row);
    if (!value) continue;
    options.push({
      id: row.id,
      value,
      source: "业绩",
      caption: performanceCaption(row, kind.field),
    });
  }
  return distinguish(options);
}
