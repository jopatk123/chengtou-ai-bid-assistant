import type { DatabaseSync } from "node:sqlite";
import type {
  BusinessFillMaterial,
  BusinessValueSource,
} from "@chengtou/contracts";
import {
  confirmedAnalysis,
  lockedVersion,
  readAnalysisFromDatabase,
} from "../analysis/analysis-results";
import type { InfoField, PurchaserField } from "@chengtou/contracts";
import { periodNoun } from "@chengtou/contracts";
import { hasTable } from "../../infra/db/table-columns";
import { currentDependencyVersion } from "../dependencies/dependency";
import { tenderKindFromDatabase } from "../analysis/tender-kind";
import { readServicePeriodFromDatabase } from "../facts/project-facts";
import type { CredentialLibrarySnapshot } from "./credential-resolver";

/** 权威值引用的项目库上游，供 M2-02-07 依赖失效标记。 */
export interface AuthorityDependency {
  type: "analysis" | "fact";
  id: string;
  version: number;
}

/** 一条权威数据：标签、值和来源，取值优先级由来源决定。 */
export interface AuthorityEntry {
  label: string;
  value: string;
  source: BusinessValueSource;
  localOnly?: boolean;
  dependency?: AuthorityDependency;
}

export const SOURCE_PRIORITY: readonly BusinessValueSource[] = [
  "user",
  "credential",
  "tender",
  "fact",
  "ai",
  "rule",
];

/** 标签归一：只去空白与全半角标点、忽略大小写；后缀本身区分含义，不能去掉。 */
export function normalizeLabel(label: string): string {
  return label
    .normalize("NFKC")
    .replace(/[\s\u3000:：()（）【】[\]·._-]/g, "")
    .toLowerCase();
}

const ALIASES: Record<string, string> = {
  投标人: "公司名称",
  投标人名称: "公司名称",
  投标人全称: "公司名称",
  投标单位: "公司名称",
  投标单位名称: "公司名称",
  企业名称: "公司名称",
  单位名称: "公司名称",
  供应商名称: "公司名称",
  公司全称: "公司名称",
  法人代表: "法定代表人",
  法人: "法定代表人",
  信用代码: "统一社会信用代码",
  社会信用代码: "统一社会信用代码",
  注册地址: "地址",
  公司地址: "地址",
  联系电话: "电话",
  联系人电话: "电话",
  电子邮箱: "邮箱",
  开户行: "开户银行",
  开户名称: "公司名称",
  招标编号: "项目编号",
  采购编号: "项目编号",
  招标项目名称: "项目名称",
  采购人名称: "采购人",
  招标人名称: "采购人",
  招标人: "采购人",
  甲方: "采购人",
  项目负责人: "项目经理",
  一级建造师注册编号: "注册编号",
  委托代理人: "授权代表",
  计划工期: "工期",
  总工期: "工期",
};

function canonical(label: string): string {
  const flat = label
    .normalize("NFKC")
    .replace(/[\s\u3000()（）:：]/g, "")
    .trim();
  return ALIASES[flat] ?? flat;
}

/** 归一化后用于匹配：别名归一，保留后缀，忽略大小写。 */
export function matchKey(label: string): string {
  return normalizeLabel(canonical(label));
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function push(
  entries: AuthorityEntry[],
  label: string,
  value: unknown,
  source: BusinessValueSource,
  localOnly = false,
  dependency?: AuthorityDependency,
): void {
  const found = text(value);
  if (found)
    entries.push({
      label: canonical(label),
      value: found,
      source,
      localOnly,
      ...(dependency ? { dependency } : {}),
    });
}

/** 资信库企业信息；证书与业绩改由字段名本地匹配，不再整表灌入权威条目。 */
export function readLibraryAuthorities(
  profile: Record<string, unknown> | null,
): AuthorityEntry[] {
  const entries: AuthorityEntry[] = [];
  if (!profile) return entries;
  push(entries, "公司名称", profile.company_name, "credential");
  push(entries, "统一社会信用代码", profile.credit_code, "credential");
  push(entries, "法定代表人", profile.legal_representative, "credential");
  push(entries, "地址", profile.address, "credential");
  push(entries, "联系人", profile.contact_person, "credential");
  push(entries, "电话", profile.contact_phone, "credential");
  push(entries, "邮箱", profile.email, "credential");
  push(entries, "开户银行", profile.bank_name, "credential");
  push(entries, "银行账号", profile.bank_account, "credential");
  return entries;
}

/** 只有明确允许致采购人的格式，才能选用已确认的唯一采购人。 */
export function purchaserSalutation(name: string, context: unknown) {
  return (
    name === "致" &&
    /^致[:：][（(](?:采购人(?:或采购代理机构)?|招标人(?:名称)?)[）)]$/.test(
      String(context).replace(/\s/g, ""),
    )
  );
}

export function confirmedPurchaser(
  db: DatabaseSync,
): AuthorityEntry | undefined {
  const scope = lockedVersion(db);
  if (!scope || !confirmedAnalysis(db, scope)) return;
  const { result } = readAnalysisFromDatabase<PurchaserField[]>(
    db,
    "partAInfo",
  );
  if (
    !result ||
    result.error ||
    result.scopeVersion !== scope ||
    !Array.isArray(result.payload)
  )
    return;
  const names = new Set(
    result.payload
      .filter((f) => f.label === "采购人")
      .map((f) => f.value.trim())
      .filter(Boolean),
  );
  if (names.size !== 1) return;
  return {
    label: "采购人",
    value: [...names][0],
    source: "tender",
    dependency: { type: "analysis", id: "partAInfo", version: result.version },
  };
}

/** 招标固定信息取已确认解析结果的 projectInfo 字段。 */
export function readTenderAuthorities(db: DatabaseSync): AuthorityEntry[] {
  const entries: AuthorityEntry[] = [];
  const scope = lockedVersion(db);
  if (!scope || !confirmedAnalysis(db, scope)) return entries;
  const { result } = readAnalysisFromDatabase<InfoField[]>(db, "projectInfo");
  if (
    !result ||
    result.error ||
    result.scopeVersion !== scope ||
    !Array.isArray(result.payload)
  )
    return entries;
  const dependency: AuthorityDependency = {
    type: "analysis",
    id: "projectInfo",
    version: result.version,
  };
  for (const field of result.payload)
    push(entries, field.label, field.value, "tender", false, dependency);
  return entries;
}

/** 已确认项目事实；AI 补全且未经核实的值不作为权威。 */
export function readFactAuthorities(db: DatabaseSync): AuthorityEntry[] {
  const entries: AuthorityEntry[] = [];
  if (!hasTable(db, "fact_item")) return entries;
  const rows = db
    .prepare(
      "SELECT id,label,value_text,source_kind FROM fact_item WHERE status='confirmed' AND value_strategy='inherit' AND (source_kind!='ai' OR verified_version=version)",
    )
    .all() as Record<string, unknown>[];
  for (const row of rows) {
    const label = text(row.label);
    const value = text(row.value_text);
    if (!label || !value || value === "【待填写】") continue;
    const source: BusinessValueSource =
      row.source_kind === "credential" || row.source_kind === "tender"
        ? row.source_kind
        : "fact";
    const id = String(row.id);
    const version = currentDependencyVersion(db, { type: "fact", id });
    if (version === null) continue;
    push(entries, label, value, source, false, { type: "fact", id, version });
  }
  return entries;
}

function readPeriodAuthorities(db: DatabaseSync): AuthorityEntry[] {
  const state = readServicePeriodFromDatabase(db);
  if (!state.confirmation || state.needsReview) return [];
  const kind = tenderKindFromDatabase(db);
  const label = periodNoun(kind);
  return [
    {
      label,
      value: state.confirmation.fact.value,
      source: "tender",
    },
  ];
}

/** 汇总并按优先级排序；同名同值时高优先级在前，低优先级的仍留作参考材料。 */
export function readAuthorities(
  db: DatabaseSync,
  snapshot: CredentialLibrarySnapshot,
): AuthorityEntry[] {
  return [
    ...readLibraryAuthorities(snapshot.profile),
    ...readTenderAuthorities(db),
    ...readPeriodAuthorities(db),
    ...readFactAuthorities(db),
  ].sort(
    (a, b) =>
      SOURCE_PRIORITY.indexOf(a.source) - SOURCE_PRIORITY.indexOf(b.source),
  );
}

/** 材料里的权威条目：去掉敏感联系方式，只留能用于判断字段填什么的条目。 */
export function authorityMaterial(
  entries: AuthorityEntry[],
): BusinessFillMaterial["authorities"] {
  const sensitive = /电话|邮箱|账号|证件号|身份证|信用代码/i;
  return entries
    .filter((entry) => !entry.localOnly && !sensitive.test(entry.label))
    .slice(0, 80)
    .map((entry) => ({
      label: entry.label,
      value: entry.value.slice(0, 200),
      source: entry.source,
    }));
}
