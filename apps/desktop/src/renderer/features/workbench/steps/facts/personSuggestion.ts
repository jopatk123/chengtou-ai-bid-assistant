import type { FactDraftCandidate } from "@chengtou/contracts";

// 未识别的条件保留在原说明中，核对后才启用匹配。
export function personSuggestion({
  label,
  sourceNote,
}: Pick<FactDraftCandidate, "label" | "sourceNote">) {
  const parts = sourceNote.split(/[；;\n]/);
  function field(key: string) {
    const value =
      parts
        .map((s) => s.trim())
        .find((s) => s.startsWith(key + "：") || s.startsWith(key + ":"))
        ?.slice(key.length + 1)
        .trim() ?? "";
    return /^(无|不详|未提及|未要求)$|或|任选|以上/.test(value) ? "" : value;
  }
  const years = field("最低年限").match(/^(\d+)年?$/);
  return {
    role: label,
    certificates: field("证书").replaceAll("、", "，"),
    titleKeyword: field("职称"),
    minYears: years?.[1] ?? "",
    note: sourceNote,
  };
}
