import type { UiDataSource } from "../queries/dataSource";
import type { OutlineNode } from "../queries/viewModels";
import { analysis, scoreItems } from "./analysis";
import { chapterFor, writingOverview } from "./chapters";
import { exportState } from "./exportState";
import { facts } from "./facts";
import { library } from "./library";
import { outlineReview } from "./outlineReview";
import { projects, STREETLIGHT } from "./projects";
import { settings } from "./settings";
import { taskCenter } from "./taskCenter";
import { addenda, bidScopeProvenance, bidScopes, sources } from "./sources";
import { aiCalls, outline, tasks, todos } from "./workbench";

/** 只有智慧路灯项目带完整工作台数据，其余演示项目打开后展示空工作台。 */
export const demoSource: UiDataSource = {
  listProjects: async () => projects,
  getWorkbench: async (projectId) => {
    const project = projects.find((item) => item.id === projectId);
    if (!project) return null;
    const full = project.id === STREETLIGHT;
    return {
      project,
      savedAt: "2026-12-09T08:31:00+08:00",
      tenderKind: "service",
      outline: full ? outline : [],
      sources: full ? sources : [],
      bidScopes: full ? bidScopes : [],
      bidScopeProvenance: full ? bidScopeProvenance : undefined,
      addenda: full ? addenda : [],
      analysis: full ? analysis : [],
      scoreItems: full ? scoreItems : [],
      tasks: full ? tasks : [],
      todos: full ? todos : [],
      aiCalls: full ? aiCalls : [],
      template: null,
    };
  },
  getOutlineReview: async (projectId) =>
    projectId === STREETLIGHT ? outlineReview : null,
  getFacts: async (projectId) => (projectId === STREETLIGHT ? facts : null),
  getChapter: async (projectId, nodeId) => {
    if (projectId !== STREETLIGHT) return null;
    const node = findLeaf(outline, nodeId);
    return node ? chapterFor(node) : null;
  },
  getWritingOverview: async (projectId) =>
    projectId === STREETLIGHT ? writingOverview : null,
  getExportState: async (projectId) =>
    projectId === STREETLIGHT ? exportState : null,
  listTasks: async () => taskCenter,
  getLibrary: async () => library,
  getSettings: async () => settings,
};

function findLeaf(nodes: OutlineNode[], id: string): OutlineNode | undefined {
  for (const node of nodes) {
    if (node.id === id && !node.children) return node;
    const found = findLeaf(node.children ?? [], id);
    if (found) return found;
  }
  return undefined;
}
