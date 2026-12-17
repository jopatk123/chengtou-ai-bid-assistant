import { randomUUID } from "node:crypto";
import {
  FACT_PLACEHOLDER,
  servicePeriodLabels,
  hasFactValue,
  type AdoptFactDraftRequest,
  type AdoptFactDraftResult,
  type FactDraftCandidate,
  type FactDraftCandidateGroup,
  type FactItem,
  type FactMissingStrategy,
  type FactSheet,
  type SaveFactSheetRequest,
} from "@chengtou/contracts";
import { withProject } from "../../infra/db/project-transaction";
import { replaceDependencies } from "../dependencies/dependency";
import { readFactDraftBasis } from "./fact-draft-basis";
import { readCompletedDraftRun } from "./fact-draft-runs";
import { applyFactSheetSave, readFactSheetFromDatabase } from "./fact-sheet";
import {
  FACT_SHEET_LIMITS,
  normalizeFactSheetRequest,
} from "./fact-sheet-request";

const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function validSelection(
  value: unknown,
): value is { groupTitle: string; label: string }[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        !!entry &&
        typeof entry === "object" &&
        typeof (entry as { groupTitle?: unknown }).groupTitle === "string" &&
        typeof (entry as { label?: unknown }).label === "string",
    )
  );
}

function selectedCandidates(
  groups: FactDraftCandidateGroup[],
  items: AdoptFactDraftRequest["items"],
): FactDraftCandidate[] {
  const all = groups.flatMap(({ items: group }) => group);
  if (items === undefined) return all;
  const wanted = new Set(
    items.map(({ groupTitle, label }) => keyOf(groupTitle, label)),
  );
  return all.filter((candidate) =>
    wanted.has(keyOf(candidate.groupTitle, candidate.label)),
  );
}

/** 分组标题与条目名称合成的匹配键；用不可见分隔符避免与正文内容冲突。 */
function keyOf(groupTitle: string, label: string): string {
  return `${groupTitle.trim()}\u0000${label.trim()}`;
}

function strategyFor(item: FactItem | undefined, sheet: FactSheet) {
  return item && item.valueStrategy !== "inherit"
    ? item.valueStrategy
    : sheet.defaultStrategy;
}

function valueFor(
  candidate: FactDraftCandidate,
  strategy: FactMissingStrategy,
): string | null {
  if (candidate.sourceKind === "ai" && strategy === "placeholder")
    return FACT_PLACEHOLDER;
  if (candidate.value !== null) return candidate.value;
  return strategy === "placeholder" ? FACT_PLACEHOLDER : null;
}

type Merge = {
  request: SaveFactSheetRequest;
  knowledgeRefs: Map<string, NonNullable<FactDraftCandidate["knowledgeRef"]>>;
  added: number;
  filled: number;
  skipped: number;
};

/** 只新增条目和补全缺值条目；已有取值的人工内容一律不覆盖。 */
function merge(sheet: FactSheet, candidates: FactDraftCandidate[]): Merge {
  const groups = sheet.groups.map(({ id, title }) => ({ id, title }));
  const items: SaveFactSheetRequest["items"] = sheet.items.map((item) => ({
    id: item.id,
    groupId: item.groupId,
    label: item.label,
    value: item.value,
    valueStrategy: item.valueStrategy,
    sourceKind: item.sourceKind,
    sourceRef: item.sourceRef,
  }));
  const original = new Map(sheet.items.map((item) => [item.id, item] as const));
  const byTitle = new Map(groups.map((group) => [group.title.trim(), group]));
  const knowledgeRefs: Merge["knowledgeRefs"] = new Map();
  const seen = new Set<string>();
  let added = 0;
  let filled = 0;
  let skipped = 0;

  for (const candidate of candidates) {
    const title = candidate.groupTitle.trim();
    const label = candidate.label.trim();
    const key = keyOf(title, label);
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);

    let group = byTitle.get(title);
    const existingId = group?.id;
    const existing = existingId
      ? items.find(
          (item) => item.groupId === existingId && item.label.trim() === label,
        )
      : undefined;
    if (
      existing &&
      (existing.valueStrategy === "omit" ||
        hasFactValue(existing.value) ||
        !hasFactValue(
          valueFor(candidate, strategyFor(original.get(existing.id), sheet)),
        ))
    ) {
      skipped += 1;
      continue;
    }
    if (!group) {
      if (groups.length >= FACT_SHEET_LIMITS.groups) {
        skipped += 1;
        continue;
      }
      group = { id: randomUUID(), title };
      groups.push(group);
      byTitle.set(title, group);
    }
    const source = {
      sourceKind: candidate.sourceKind,
      sourceRef: { note: candidate.sourceNote },
    };
    if (existing) {
      if (candidate.knowledgeRef)
        knowledgeRefs.set(existing.id, candidate.knowledgeRef);
      existing.value = valueFor(
        candidate,
        strategyFor(original.get(existing.id), sheet),
      );
      existing.sourceKind = source.sourceKind;
      existing.sourceRef = source.sourceRef;
      filled += 1;
      continue;
    }
    if (items.length >= FACT_SHEET_LIMITS.items) {
      skipped += 1;
      continue;
    }
    const id = randomUUID();
    if (candidate.knowledgeRef) knowledgeRefs.set(id, candidate.knowledgeRef);
    items.push({
      id,
      groupId: group.id,
      label,
      value: valueFor(candidate, sheet.defaultStrategy),
      valueStrategy: "inherit",
      ...source,
    });
    added += 1;
  }

  return {
    knowledgeRefs,
    request: { expectedVersion: sheet.version, groups, items },
    added,
    filled,
    skipped,
  };
}

/** 人工采用起草候选：写入事实表并按同一套版本与状态规则保存。 */
export function adoptFactDraft(
  folder: string,
  request: AdoptFactDraftRequest,
): AdoptFactDraftResult {
  if (
    !request ||
    typeof request.runId !== "string" ||
    !uuid.test(request.runId) ||
    !Number.isSafeInteger(request.expectedVersion) ||
    request.expectedVersion < 0 ||
    (request.items !== undefined && !validSelection(request.items))
  )
    throw new Error("事实起草采用请求无效。");

  return withProject(folder, (db) => {
    const run = readCompletedDraftRun(db, request.runId);
    if (!run) return { status: "not_found" };
    const basis = readFactDraftBasis(db);
    if (basis.status !== "ready" || basis.basisKey !== run.basisKey)
      return { status: "input_changed" };
    const sheet = readFactSheetFromDatabase(db);
    if (sheet.version !== request.expectedVersion)
      return { status: "conflict", sheet };

    let candidates = selectedCandidates(run.groups, request.items);
    if (request.organize) {
      candidates = candidates
        .filter(
          (c) =>
            c.category !== "person" &&
            c.category !== "price" &&
            !servicePeriodLabels.some((label) => label === c.label),
        )
        .map((c) => {
          // 换组时沿用唯一的同名条目，避免重复录入，也保护已有人工值。
          const matches = sheet.items.filter((i) => i.label === c.label);
          const group =
            matches.length === 1
              ? sheet.groups.find((g) => g.id === matches[0].groupId)
              : undefined;
          const candidate = group ? { ...c, groupTitle: group.title } : c;
          if (
            c.sourceKind === "tender" &&
            c.value &&
            !basis.evidence.tender.some((t) => t.includes(c.value!))
          )
            return {
              ...candidate,
              value: null,
              sourceNote: "未找到逐字依据，请核对招标原文",
            };
          return candidate;
        });
    }
    const merged = merge(sheet, candidates);
    const result = applyFactSheetSave(
      db,
      normalizeFactSheetRequest(merged.request),
    );
    if (result.status === "conflict")
      return { status: "conflict", sheet: result.sheet };
    // 只有本次真正写入的条目才记为起草结果：它们的上游是起草时引用的解析项。
    const before = new Map(
      sheet.items.map((item) => [item.id, item.version] as const),
    );
    const deps = basis.analysis.map(({ key, version }) => ({
      type: "analysis" as const,
      id: key,
      version,
    }));
    for (const item of result.sheet.items) {
      if (before.get(item.id) === item.version) continue;
      const source = merged.knowledgeRefs.get(item.id);
      const value = item.value;
      const matching =
        item.sourceKind === "tender" && hasFactValue(value)
          ? deps.filter((_, index) =>
              basis.analysis[index].passages?.some((t) => t.includes(value)),
            )
          : [];
      // 无法定位到特定解析结果时保留全部依赖。
      const upstream = matching.length ? matching : deps;
      replaceDependencies(
        db,
        { type: "fact_item", id: item.id },
        source
          ? [
              ...upstream,
              {
                type: "knowledge",
                id: source.documentId,
                version: source.version,
              },
            ]
          : upstream,
      );
    }
    return {
      status: "adopted",
      sheet: readFactSheetFromDatabase(db),
      added: merged.added,
      filled: merged.filled,
      skipped: merged.skipped,
    };
  });
}
