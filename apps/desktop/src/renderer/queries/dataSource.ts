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

const localSource: UiDataSource = {
  listProjects: () => window.projects.list(),
  async getWorkbench(id) {
    const project = await window.projects.open(id);
    if (!project) return null;
    const info = await window.projects.projectInfo(id);
    const result = info.result;
    return {
      project,
      savedAt: project.updatedAt,
      outline: [],
      sources: (await window.projects.sources(id)).map((file) => ({
        ...file,
        kind: "docx",
        role: "tender",
        blockCount: file.blocks.length,
      })),
      scopeOptions: await window.projects.scopes(id),
      bidScopes: [],
      addenda: [],
      projectInfo: info,
      analysis: [
        {
          key: "projectInfo",
          title: "项目信息",
          group: "project",
          required: true,
          state: result ? (result.error ? "failed" : "found") : "not_run",
          error: result?.error,
          body:
            result && !result.error
              ? { kind: "fields", fields: result.fields }
              : undefined,
        },
      ],
      scoreItems: [],
      tasks: [],
      todos: [],
      aiCalls: [],
    };
  },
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

/** 演示模式（`--mode demo`）加载本地演示数据；正式构建不含演示数据，项目由主进程读取。 */
export function dataSource(): Promise<UiDataSource> {
  pending ??= isDemoMode
    ? import("../demo/demoSource").then((module) => module.demoSource)
    : Promise.resolve(localSource);
  return pending;
}
