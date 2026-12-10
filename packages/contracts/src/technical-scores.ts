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
  lockedVersion: number | null;
  result:
    | ({
        version: number;
        scopeVersion: number;
        manual?: import("./analysis-confirmation").ManualConclusion;
        error?: string;
      } & TechnicalScores)
    | null;
}
