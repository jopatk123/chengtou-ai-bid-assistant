import {
  servicePeriodLabels,
  findingGroups,
  type TenderFinding,
} from "@chengtou/contracts";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";

const nameOf = (label: string) =>
  servicePeriodLabels.some((s) => s === label) ? "服务期限" : label;
export function reportChecks(
  data: Pick<
    WorkbenchSnapshot,
    "technicalScores" | "delivery" | "purchaser" | "projectInfo"
  >,
  scope: number,
  findings: TenderFinding[],
) {
  const issues = (
    data.technicalScores?.result?.scopeVersion === scope
      ? (data.technicalScores.warnings ?? [])
      : []
  ).map((message) => ({
    key: "techRequirements",
    message,
  }));
  for (const [key, state] of Object.entries({
    projectInfo: data.projectInfo,
    partAInfo: data.purchaser,
    deliveryAndServiceRequirements: data.delivery,
  })) {
    if (state?.result?.scopeVersion !== scope || state.result.manual) continue;
    const values = new Map<string, Set<string>>();
    function add(label: string, value: string) {
      const name = nameOf(label);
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
        issues.push({
          key,
          message: `${label}有 ${options.size} 种表述，请对照出处核对。`,
        });
  }
  return issues;
}

export function isMissing(error?: string) {
  return (
    !!error &&
    /^(未提取到明确标注|未找到明确标注|未找到能明确归属)/u.test(error)
  );
}
