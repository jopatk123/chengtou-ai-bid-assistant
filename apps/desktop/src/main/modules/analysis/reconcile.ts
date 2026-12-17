import type { DatabaseSync } from "node:sqlite";
import {
  findingGroups,
  technicalAnalysisKeys,
  servicePeriodLabels,
  type TenderFinding,
  type TenderReport,
  type TechnicalScores,
  type WorkingCopy,
  type ReviewFinding,
  type InfoField,
} from "@chengtou/contracts";
import {
  readAnalysisFromDatabase,
  appendFinding,
} from "../../analysis-results";
import { findingIdentity } from "./evidence";

type Entry = {
  source: InfoField["source"] & { row?: number };
  text?: string;
  value?: string;
  label?: string;
  automaticId?: string;
  originalError?: string;
};
const normalized = (s: string) => s.trim().replace(/[。；;]+$/u, "");
const fieldName = (label?: string) =>
  servicePeriodLabels.some((l) => l === label) ? "服务期限" : label;

function sameScore(scores: TechnicalScores, f: TenderFinding) {
  return scores.items.some(
    (i) =>
      i.sourceKey === [f.fileId, f.generation, f.ordinal].join(":") &&
      i.row === f.row &&
      i.points === f.points &&
      i.name === f.label &&
      i.criterion === f.quote,
  );
}

function exactEntry(entries: Entry[], f: TenderFinding) {
  return entries.find((e) =>
    e.text !== undefined
      ? normalized(e.text) === normalized(f.quote)
      : e.label === f.label && e.value === f.quote,
  );
}

// 只接受独立整行或明确的键值对。单凭模型的分类不能补入联系人、评分或局部引文。
function addition(
  copy: WorkingCopy,
  f: TenderFinding,
  entries: Entry[],
  peers: TenderFinding[],
): Entry | undefined {
  const file = copy.files.find(
    (file) => file.id === f.fileId && file.generation === f.generation,
  );
  const block = file?.blocks.find((b) => b.ordinal === f.ordinal);
  if (
    !block ||
    f.row ||
    block.rows?.length ||
    /否决|无效|废标|不予受理|疑问/u.test(f.quote)
  )
    return;
  const lines = block.text.split(/\r?\n/u).map((l) => l.trim());
  const source = {
    fileId: f.fileId,
    generation: f.generation,
    ordinal: f.ordinal,
    block,
    label: f.location,
  };
  const base = { source, automaticId: findingIdentity(f) };
  if (f.group === "项目概述" || f.group === "编制要求") {
    if (
      !lines.includes(f.quote) ||
      f.quote.length < 6 ||
      /[：:]/u.test(f.quote)
    )
      return;
    const anchored = entries.some(
      (e) =>
        e.source.fileId === f.fileId &&
        e.source.generation === f.generation &&
        e.source.ordinal === f.ordinal,
    );
    const related =
      f.group === "项目概述"
        ? anchored &&
          /[。；]$/u.test(f.quote) &&
          !/评分|得分|投标|响应文件|截止|期限|合同|资格|预算|付款|报价|保证金/u.test(
            f.quote,
          )
        : /(投标|响应)文件.*(?:应|须|不得|包含|包括|提交|装订|密封)/u.test(
            f.quote,
          );
    if (!related || entries.some((e) => e.text?.includes(f.quote))) return;
    return { ...base, text: f.quote };
  }
  if (f.group !== "项目信息" && f.group !== "交付服务") return;
  const label = fieldName(f.label);
  if (
    entries.some((e) => fieldName(e.label) === label) ||
    peers.some((p) => fieldName(p.label) === label && p.quote !== f.quote)
  )
    return;
  if (
    !lines.some((line) =>
      [
        f.label + "为" + f.quote,
        f.label + "是" + f.quote,
        f.label + "：" + f.quote,
        f.label + ":" + f.quote,
      ].includes(line),
    )
  )
    return;
  return { ...base, label: f.label, value: f.quote };
}

// 只在发布新报告的事务中追加。读取时重新对照当前版本，人工改写后旧匹配不再算作已核对。
export function reconcileFindings(
  db: DatabaseSync,
  report: TenderReport,
  copy?: WorkingCopy,
) {
  for (const key of technicalAnalysisKeys) {
    const peers = report.findings.filter((f) => findingGroups[f.group] === key);
    if (!peers.length) continue;
    const { result } = readAnalysisFromDatabase<TechnicalScores | Entry[]>(
      db,
      key,
    );
    const current =
      result?.scopeVersion === report.scope && !result.manual ? result : null;
    const data = current?.payload;
    const entries = Array.isArray(data) ? [...data] : [];
    const before = entries.length;
    for (const f of peers) {
      if (f.keepPending || (!f.automatic && f.status !== "待核对")) continue;
      const entry = exactEntry(entries, f);
      const matches =
        data && !Array.isArray(data) ? sameScore(data, f) : !!entry;
      if (f.automatic === "已补入" && entry?.automaticId === findingIdentity(f))
        continue;
      if (f.automatic) {
        delete f.automatic;
        f.status = "待核对";
      }
      if (matches) {
        f.status = "已核对";
        f.automatic = "已匹配";
        continue;
      }
      if (
        !copy ||
        !current ||
        current.userEdited ||
        key === "techRequirements" ||
        (current.error && !current.error.startsWith("未提取到"))
      )
        continue;
      const extra = addition(copy, f, entries, peers);
      if (!extra) continue;
      entries.push({
        ...extra,
        originalError: current.error ?? entries[0]?.originalError,
      });
      f.automatic = "已补入";
      f.status = "已采纳";
    }
    if (current && entries.length > before)
      appendFinding(db, key, report.scope, current.version, () => entries);
  }
}

export function undoAddition(
  db: DatabaseSync,
  request: ReviewFinding,
  f: TenderFinding,
) {
  const key = findingGroups[f.group];
  if (!key || f.automatic !== "已补入")
    throw new Error("该项没有自动补入记录。");
  const { result } = readAnalysisFromDatabase<Entry[]>(db, key);
  const entries = result?.payload;
  const entry = Array.isArray(entries) && exactEntry(entries, f);
  if (!entry || entry.automaticId !== findingIdentity(f) || !entries)
    throw new Error("原文已修改，请核对最新结果。");
  const rest = entries.filter((e) => e !== entry);
  appendFinding(
    db,
    key,
    request.scope,
    request.resultVersion,
    () =>
      !rest.length ? null : result?.userEdited ? { editedFields: rest } : rest,
    rest.length ? null : (entry.originalError ?? "未提取到明确原文，请核对。"),
  );
}
