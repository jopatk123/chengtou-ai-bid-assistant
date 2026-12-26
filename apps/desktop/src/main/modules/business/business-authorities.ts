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
import {
  readLockedCopy,
  tenderKindFromDatabase,
} from "../analysis/tender-kind";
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
  招标项目编号: "项目编号",
  采购编号: "项目编号",
  招标项目名称: "项目名称",
  采购人名称: "采购人",
  招标人名称: "采购人",
  招标人: "采购人",
  甲方: "采购人",
  项目负责人: "项目经理",
  项目负责人姓名: "项目经理",
  项目经理姓名: "项目经理",
  一级建造师注册编号: "注册编号",
  委托代理人: "授权代表",
  计划工期: "工期",
  总工期: "工期",
  日期: "投标日期",
  单位性质: "单位性质",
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

/** 附件文件名匹配：去掉复印件等后缀，让「营业执照.png」对上「营业执照（复印件）」。 */
export function attachmentFileKey(name: string): string {
  const key = matchKey(name.replace(/\.(png|jpe?g|gif|bmp)$/iu, "")).replace(
    /(?:复印件|扫描件|附件|证明材料)$/u,
    "",
  );
  if (
    /投标保证金(?:转账回单|回单|保函|凭证)?$/.test(key) ||
    /保证金(?:转账回单|回单|凭证)$/.test(key)
  )
    return "投标保证金凭证";
  return key;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** 资信库演示标注不进投标正文。 */
function displayValue(value: unknown): string | null {
  const found = text(value);
  if (!found) return null;
  const cleaned = found
    .replace(/（虚构[^）]*）/gu, "")
    .replace(/\(虚构[^)]*\)/gu, "")
    .trim();
  return cleaned || null;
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
  push(entries, "公司名称", displayValue(profile.company_name), "credential");
  push(entries, "统一社会信用代码", profile.credit_code, "credential");
  push(
    entries,
    "法定代表人",
    displayValue(profile.legal_representative),
    "credential",
  );
  push(entries, "地址", displayValue(profile.address), "credential");
  push(entries, "联系人", displayValue(profile.contact_person), "credential");
  push(entries, "电话", profile.contact_phone, "credential");
  push(entries, "邮箱", profile.email, "credential");
  push(entries, "开户银行", profile.bank_name, "credential");
  push(entries, "银行账号", profile.bank_account, "credential");
  const extra = extraFields(profile.extra_json);
  push(
    entries,
    "授权代表",
    displayValue(extra.授权代表 ?? extra.委托代理人),
    "credential",
  );
  push(
    entries,
    "单位性质",
    extra.单位性质 ?? extra.companyNature,
    "credential",
  );
  push(entries, "性别", extra.法定代表人性别 ?? extra.性别, "credential");
  push(entries, "职务", extra.法定代表人职务 ?? extra.职务, "credential");
  push(entries, "投标日期", extra.投标日期 ?? extra.bidDate, "credential");
  return entries;
}

function extraFields(raw: unknown): Record<string, string> {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).flatMap(
        ([key, value]) =>
          typeof value === "string" && value.trim()
            ? [[key, value.trim()] as const]
            : [],
      ),
    );
  } catch {
    return {};
  }
}

/** 只有明确允许致采购人的格式，才能选用已确认的唯一采购人。 */
export function purchaserSalutation(name: string, context: unknown) {
  const compact = String(context).replace(/\s/g, "");
  return (
    name === "致" &&
    (/^致[:：][（(](?:采购人(?:或采购代理机构)?|招标人(?:名称)?)[）)]$/.test(
      compact,
    ) ||
      /^致[:：][＿_]{2,}$/.test(compact))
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
  const unique = names.size === 1 ? [...names][0] : purchaserFromLockedCopy(db);
  if (!unique) return;
  return {
    label: "采购人",
    value: unique,
    source: "tender",
    dependency: { type: "analysis", id: "partAInfo", version: result.version },
  };
}

function purchaserFromLockedCopy(db: DatabaseSync): string | undefined {
  const copy = readLockedCopy(db);
  const names = new Set<string>();
  for (const file of copy?.files ?? []) {
    for (const block of file.blocks ?? []) {
      const text = String(block.text ?? "").replace(/\s+/gu, "");
      const match = /招标人(?:名称)?[：:]\s*([^。；]{4,40}?有限公司)/u.exec(
        text,
      );
      if (match) names.add(match[1]);
    }
  }
  return names.size === 1 ? [...names][0] : undefined;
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
  const locked = matchLockedConstructionFields(lockedTexts(db));
  if (
    !entries.some((entry) => matchKey(entry.label) === matchKey("项目编号"))
  ) {
    const bidNo = locked.bidNo;
    if (bidNo) push(entries, "项目编号", bidNo, "tender", false, dependency);
  }
  if (locked.defect) push(entries, "缺陷责任期", locked.defect, "tender");
  if (locked.quality) push(entries, "质量要求", locked.quality, "tender");
  if (locked.bond) push(entries, "投标保证金", locked.bond, "tender");
  return entries;
}

function lockedTexts(db: DatabaseSync): string[] {
  const copy = readLockedCopy(db);
  const texts: string[] = [];
  for (const file of copy?.files ?? []) {
    let previous = -1;
    for (const block of file.blocks) {
      if (block.ordinal !== previous + 1) texts.push("");
      texts.push(block.text);
      previous = block.ordinal;
    }
    texts.push("");
  }
  return texts;
}

function uniqueMatch(texts: readonly string[], pattern: RegExp) {
  const found = new Set<string>();
  for (const raw of texts) {
    const match = pattern.exec(raw.replace(/\s+/gu, ""));
    if (match?.[1]) found.add(match[1]);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

// 装配式建筑的附加要求常跨多行，缺少句末时不能把半句话作为已确认值。
function constructionQuality(texts: readonly string[]) {
  const values = new Set<string>();
  for (const [index, raw] of texts.entries()) {
    const match = /质量要求[：:]?(合格|优良|符合工程施工质量验收规范.*)/u.exec(
      raw.replace(/\s+/gu, ""),
    );
    if (!match) continue;
    let value = match[1];
    if (value.includes("，装配式建筑")) {
      for (let i = index + 1; i < index + 10 && !/[。；]/u.test(value); i++) {
        const next = texts[i]?.replace(/\s+/gu, "");
        if (!next || /^\d+\.\d+|^[^，。]{1,12}[：:]/u.test(next))
          return undefined;
        value += next;
      }
      if (!/[。；]/u.test(value)) return undefined;
    }
    values.add(value.split(/[。；]/u)[0]);
  }
  return values.size === 1 ? [...values][0] : undefined;
}

/** 施工招标原文里的编号、保证金、缺陷责任期、质量要求；多值冲突时不取。 */
export function matchLockedConstructionFields(texts: readonly string[]) {
  return {
    bidNo: uniqueMatch(
      texts,
      /招标(?:项目)?编号[：:]((?:[\u4e00-\u9fff]{1,16})?[A-Za-z0-9[\]〔〕【】-]{4,32}号?)/u,
    ),
    defect: uniqueMatch(texts, /缺陷责任期(?:的具体期限)?[：:](\d+个月)/u),
    bond:
      uniqueMatch(texts, /投标保证金提交的金额[：:]?(\d+万元)/u) ??
      uniqueMatch(texts, /投标保证金[：:]?(?:人民币)?(\d+万元)/u),
    quality: constructionQuality(texts),
  };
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
  if (
    !entries.some((entry) => matchKey(entry.label) === matchKey("注册编号"))
  ) {
    const reg = uniqueMatch(
      rows.map((row) => String(row.value_text ?? "")),
      /注册(?:证书)?(?:编号|号)[：:]?([京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼]\d{8,18})/u,
    );
    if (reg) push(entries, "注册编号", reg, "fact");
  }
  return entries;
}

/** 资信库业绩压成「类似项目情况」一行，供施工资格审查空位回填。 */
export function similarProjectsSummary(
  performances: CredentialLibrarySnapshot["performances"],
): string | undefined {
  if (!performances.length) return;
  const lines = performances.map((row) =>
    [
      row.projectName.replace(/（虚构(?:工程|项目)）/gu, "").trim(),
      row.clientName?.replace(/（虚构单位）/gu, "").trim(),
      row.amountWan != null ? `${row.amountWan}万元` : "",
      row.completedAt ?? "",
    ]
      .filter(Boolean)
      .join("，"),
  );
  return lines.some(Boolean) ? lines.join("；") : undefined;
}

function readPeriodAuthorities(db: DatabaseSync): AuthorityEntry[] {
  const state = readServicePeriodFromDatabase(db);
  if (!state.confirmation || state.needsReview) return [];
  const kind = tenderKindFromDatabase(db);
  const label = periodNoun(kind);
  const raw = state.confirmation.fact.value;
  const days = /(\d+)\s*个?日历天/u.exec(raw.replace(/\s+/gu, ""));
  return [
    {
      label,
      value: days ? days[1] + "日历天" : raw,
      source: "tender",
    },
  ];
}

/** 汇总并按优先级排序；同名同值时高优先级在前，低优先级的仍留作参考材料。 */
export function readAuthorities(
  db: DatabaseSync,
  snapshot: CredentialLibrarySnapshot,
): AuthorityEntry[] {
  const purchaser = confirmedPurchaser(db);
  const similar: AuthorityEntry[] = [];
  push(
    similar,
    "类似项目情况",
    similarProjectsSummary(snapshot.performances),
    "credential",
    true,
  );
  return [
    ...readLibraryAuthorities(snapshot.profile),
    ...readTenderAuthorities(db),
    ...(purchaser ? [purchaser] : []),
    ...readPeriodAuthorities(db),
    ...readFactAuthorities(db),
    ...similar,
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
