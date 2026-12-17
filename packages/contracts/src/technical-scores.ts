import type { InfoField } from "./project-info";

export interface TechnicalScore {
  id: string;
  name: string;
  points: number;
  criterion: string;
  sourceKey: string;
  row: number;
}
export interface TechnicalScores {
  items: TechnicalScore[];
  rules: { text: string; sourceKey: string; row: number }[];
  sources: Record<string, InfoField["source"]>;
}
export interface TechnicalScoreState {
  warnings?: string[];
  confirmedAt?: string;
  analysisRevision?: string;
  lockedVersion: number | null;
  result:
    | ({
        userEdited?: boolean;
        version: number;
        scopeVersion: number;
        manual?: import("./analysis-confirmation").ManualConclusion;
        error?: string;
      } & TechnicalScores)
    | null;
}

export function validScorePoints(value: string) {
  return (
    /^\d+(?:\.\d+)?$/u.test(value.trim()) &&
    Number.isFinite(Number(value)) &&
    Number(value) > 0
  );
}

export function scoreEditFields(scores: TechnicalScores) {
  function sourceLabel(key: string, row: number) {
    return { label: `${scores.sources[key].label} · 行 ${row}` };
  }
  return [
    ...scores.items.flatMap((item, index) => {
      const source = sourceLabel(item.sourceKey, item.row);
      const prefix = `评分项 ${index + 1} · `;
      return [
        { label: prefix + "名称", value: item.name, source },
        {
          label: prefix + "分值",
          value: String(item.points),
          source,
          points: true,
        },
        { label: prefix + "标准", value: item.criterion, source },
      ];
    }),
    ...scores.rules.map((rule, index) => ({
      label: `评分说明 ${index + 1}`,
      value: rule.text,
      source: sourceLabel(rule.sourceKey, rule.row),
    })),
  ];
}
