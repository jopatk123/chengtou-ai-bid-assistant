import type { InfoField } from "./project-info";

export interface ResponseRequirement {
  text: string;
  source: InfoField["source"] & { row?: number };
}
export interface ResponseRequirementsState {
  lockedVersion: number | null;
  result: {
    version: number;
    scopeVersion: number;
    clauses: ResponseRequirement[];
    error?: string;
  } | null;
}
