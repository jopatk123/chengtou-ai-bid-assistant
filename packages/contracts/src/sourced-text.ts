import type { InfoField } from "./project-info";

export interface SourcedPassage {
  text: string;
  source: InfoField["source"] & { row?: number };
}
export interface SourcedTextState {
  lockedVersion: number | null;
  result: {
    version: number;
    scopeVersion: number;
    clauses: SourcedPassage[];
    error?: string;
  } | null;
}
