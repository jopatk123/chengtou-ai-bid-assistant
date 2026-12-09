import type { ExportState } from "./export";
import type { FactSheet } from "./facts";
import type { Library } from "./library";
import type { OutlineReview } from "./outline";
import type { AppSettings } from "./settings";
import type { TaskRecord } from "./tasks";
import type { ProjectSummary, WorkbenchSnapshot } from "./viewModels";
import type { Chapter, WritingOverview } from "./writing";

export type UiDataSource = {
  listProjects(): Promise<ProjectSummary[]>;
  getWorkbench(projectId: string): Promise<WorkbenchSnapshot | null>;
  getOutlineReview(projectId: string): Promise<OutlineReview | null>;
  getFacts(projectId: string): Promise<FactSheet | null>;
  getChapter(projectId: string, nodeId: string): Promise<Chapter | null>;
  getWritingOverview(projectId: string): Promise<WritingOverview | null>;
  getExportState(projectId: string): Promise<ExportState | null>;
  listTasks(): Promise<TaskRecord[]>;
  getLibrary(): Promise<Library | null>;
  getSettings(): Promise<AppSettings | null>;
};

const emptySource: UiDataSource = {
  listProjects: async () => [],
  getWorkbench: async () => null,
  getOutlineReview: async () => null,
  getFacts: async () => null,
  getChapter: async () => null,
  getWritingOverview: async () => null,
  getExportState: async () => null,
  listTasks: async () => [],
  getLibrary: async () => null,
  getSettings: async () => null,
};

export const isDemoMode = import.meta.env.MODE === "demo";

let pending: Promise<UiDataSource> | undefined;

/** 演示模式（`--mode demo`）加载本地演示数据；正式构建不含演示数据，接入 IPC 前一律返回空。 */
export function dataSource(): Promise<UiDataSource> {
  pending ??= isDemoMode
    ? import("../demo/demoSource").then((module) => module.demoSource)
    : Promise.resolve(emptySource);
  return pending;
}
