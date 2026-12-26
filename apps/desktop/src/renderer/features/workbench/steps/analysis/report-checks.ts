import {
  constructionPeriodLabels,
  servicePeriodLabels,
  findingGroups,
  periodNoun,
  type TenderFinding,
} from "@chengtou/contracts";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";

const nameOf = (label: string, kind: WorkbenchSnapshot["tenderKind"]) =>
  servicePeriodLabels.some((s) => s === label)
    ? periodNoun(
        kind === "construction" &&
          constructionPeriodLabels.some((name) => name === label)
          ? "construction"
          : (kind ?? "service"),
      )
    : label;
function fieldChecks(
  data: Pick<
    WorkbenchSnapshot,
    "technicalScores" | "delivery" | "purchaser" | "projectInfo" | "tenderKind"
  >,
  scope: number,
  findings: TenderFinding[],
) {
  const conflicts = new Map<
    string,
    { key: string; label: string; count: number }
  >();
  for (const [key, state] of Object.entries({
    projectInfo: data.projectInfo,
    partAInfo: data.purchaser,
    deliveryAndServiceRequirements: data.delivery,
  })) {
    if (state?.result?.scopeVersion !== scope || state.result.manual) continue;
    const values = new Map<string, Set<string>>();
    function add(label: string, value: string) {
      const name = nameOf(label, data.tenderKind);
      const set = values.get(name) ?? new Set<string>();
      set.add(value.trim());
      values.set(name, set);
    }
    for (const field of state.result.fields) add(field.label, field.value);
    for (const f of findings)
      if (f.status === "待核对" && findingGroups[f.group] === key)
        add(f.label, f.quote);
    for (const [label, options] of values)
      if (options.size > 1)
        conflicts.set(key + ":" + label, { key, label, count: options.size });
  }
  return conflicts;
}

export function reportChecks(...args: Parameters<typeof fieldChecks>) {
  const [data, scope] = args;
  const issues = (
    data.technicalScores?.result?.scopeVersion === scope
      ? (data.technicalScores.warnings ?? [])
      : []
  ).map((message) => ({
    key: "techRequirements",
    message,
  }));
  for (const { key, label, count } of fieldChecks(...args).values()) {
    issues.push({
      key,
      message: label + "有 " + count + " 种表述，请对照出处核对。",
    });
  }
  return issues;
}

export function findingRows(
  data: Pick<
    WorkbenchSnapshot,
    | "technicalScores"
    | "delivery"
    | "purchaser"
    | "projectInfo"
    | "projectOverview"
    | "responseRequirements"
    | "tenderKind"
  >,
  scope: number,
  findings: TenderFinding[],
) {
  const conflicts = fieldChecks(data, scope, findings);
  const results = {
    techRequirements: data.technicalScores?.result,
    projectInfo: data.projectInfo?.result,
    partAInfo: data.purchaser?.result,
    deliveryAndServiceRequirements: data.delivery?.result,
    responseFileRequirements: data.responseRequirements?.result,
    projectOverview: data.projectOverview?.result,
  };
  return findings.map((f, index) => {
    const target = findingGroups[f.group];
    const result = target ? results[target] : undefined;
    const current = result?.scopeVersion === scope ? result : undefined;
    const scores = current && "items" in current ? current.items : [];
    const score = scores.find(
      (item) =>
        item.sourceKey === [f.fileId, f.generation, f.ordinal].join(":") &&
        item.row === f.row,
    );
    const nameConflict = !score && scores.some((i) => i.name === f.label);
    const manual = !!current?.manual;
    const sameFields =
      current && "fields" in current
        ? current.fields.filter(
            (field) =>
              nameOf(field.label, data.tenderKind) ===
              nameOf(f.label, data.tenderKind),
          )
        : [];
    const included =
      current &&
      ("fields" in current
        ? sameFields.some((field) => field.value.trim() === f.quote.trim())
        : "clauses" in current
          ? current.clauses.some((c) => c.text === f.quote)
          : score &&
            score.points === f.points &&
            score.name === f.label &&
            score.criterion === f.quote);
    const fieldConflict = conflicts.has(
      target + ":" + nameOf(f.label, data.tenderKind),
    );
    // 仅候选之间有分歧时，允许采纳其中一条。已有同名字段时只能编辑，避免重复追加。
    const canAdopt =
      !!target &&
      !manual &&
      !score &&
      !nameConflict &&
      !sameFields.length &&
      !included;
    const risk = ["否决风险", "强制要求", "疑点"].includes(f.group);
    const kind =
      f.status !== "待核对"
        ? "归档"
        : risk
          ? "风险与疑点"
          : !target || included
            ? "归档"
            : manual || score || nameConflict || fieldConflict
              ? "内容冲突"
              : "建议补充";
    return {
      f,
      index,
      target,
      score,
      nameConflict,
      manual,
      included,
      fieldConflict,
      canAdopt,
      kind,
      risk,
    };
  });
}

export function isMissing(error?: string) {
  return (
    !!error &&
    /^(未提取到明确标注|未找到明确标注|未找到能明确归属)/u.test(error)
  );
}
