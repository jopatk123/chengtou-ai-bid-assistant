import { BrowserWindow, dialog, ipcMain } from "electron";
import { basename } from "node:path";
import type {
  AddendumDecisionKind,
  RunSourceConflictModelRequest,
  SourceImportItem,
  SourceRole,
} from "@chengtou/contracts";
import { setSourceRole } from "./project-sources";
import { removeSource } from "./source-removal";
import { SOURCE_EXTENSIONS } from "./source-format";
import {
  decideAddendumConflict,
  listAddendumConflicts,
} from "../analysis/addendum-conflicts";
import type { ConflictModelRunner } from "./conflict-model-runner";
import type { ProjectStore } from "../../projects";
import {
  forProject,
  listAcrossProjects,
  type IpcContext,
} from "../../infra/ipc/context";

/** 招标来源文件：导入、转换、移除、角色标记，以及补遗冲突识别与决议。 */
export function registerSourceIpc(deps: {
  ctx: IpcContext;
  projects: ProjectStore;
  conflictModelRunner: ConflictModelRunner;
  /** 在工作线程里解析或转换源文件，避免阻塞主进程。 */
  runSourceWorker(
    input:
      | { folder: string; file: string }
      | { folder: string; action: "convert"; sourceId: string },
  ): Promise<unknown>;
}) {
  const { ctx, projects } = deps;
  const project = forProject(ctx);

  ipcMain.handle("source.list", (_, id: string) => projects.sources(id));
  ipcMain.handle(
    "source.setRole",
    project((folder, sourceId: string, role: SourceRole) =>
      setSourceRole(folder, sourceId, role),
    ),
  );
  ipcMain.handle(
    "source.remove",
    async (event, id: string, sourceId: string) => {
      const owner = BrowserWindow.fromWebContents(event.sender);
      const file = projects
        .sources(id)
        .find((source) => source.id === sourceId);
      if (!owner || !file) throw new Error("窗口已关闭或文件不存在");
      const { response } = await dialog.showMessageBox(owner, {
        type: "question",
        message: `从本次投标中移除「${file.name}」？`,
        detail: file.generation
          ? "保留原件和历史出处。请重新核对范围和补遗，已有解析及下游结果需复核。"
          : "保留原件，移除后可用其余已转换的文件确认范围。",
        buttons: ["取消", "移除"],
        defaultId: 0,
        cancelId: 0,
      });
      if (response !== 1) return false;
      removeSource(ctx.projectFolder(id), sourceId, true);
      return true;
    },
  );
  ipcMain.handle(
    "source.listAddenda",
    project((folder) => listAddendumConflicts(folder)),
  );
  ipcMain.handle(
    "source.decideAddendum",
    project((folder, key: string, decision: AddendumDecisionKind) =>
      decideAddendumConflict(folder, key, decision),
    ),
  );
  ipcMain.handle(
    "source.readConflictModel",
    project((folder) => deps.conflictModelRunner.read(folder)),
  );
  ipcMain.handle(
    "source.readConflictModelMaterial",
    project((folder) => deps.conflictModelRunner.material(folder)),
  );
  ipcMain.handle(
    "source.detectConflicts",
    project((folder, request: RunSourceConflictModelRequest) =>
      deps.conflictModelRunner.run(folder, request),
    ),
  );
  ipcMain.handle(
    "source.cancelConflictDetection",
    project((folder, runId: string) =>
      deps.conflictModelRunner.cancel(folder, runId),
    ),
  );
  ipcMain.handle("source.listConflictTasks", (_, id?: string) =>
    listAcrossProjects(
      ctx,
      id,
      (folder, projectId) => deps.conflictModelRunner.list(folder, projectId),
      "无法读取项目的补遗冲突识别任务",
      (task) => task.startedAt,
    ),
  );
  ipcMain.handle(
    "source.convertSource",
    project((folder, sourceId: string) =>
      deps.runSourceWorker({ action: "convert", folder, sourceId }),
    ),
  );
  ipcMain.handle(
    "source.importSource",
    async (event, id: string, dropped?: string[]) => {
      const folder = ctx.projectFolder(id);
      const owner = BrowserWindow.fromWebContents(event.sender);
      if (!owner) throw new Error("工作台窗口已关闭");
      const { canceled, filePaths } = dropped
        ? { canceled: false, filePaths: dropped.filter(Boolean) }
        : await dialog.showOpenDialog(owner, {
            title: "导入招标文件",
            properties: ["openFile", "multiSelections"],
            filters: [
              {
                name: "招标文件（DOCX、PDF、XLSX）",
                extensions: SOURCE_EXTENSIONS,
              },
            ],
          });
      const files: SourceImportItem[] = [];
      if (canceled || !filePaths.length) return { files };
      for (const file of filePaths) {
        const name = basename(file);
        try {
          const result = await deps.runSourceWorker({ folder, file });
          files.push({
            name,
            result: result === "imported" ? "imported" : "duplicate",
          });
        } catch (error) {
          // 未登记就失败的情况（格式、大小、占用）没有文件行可挂提示，随结果返回。
          files.push({
            name,
            result: "rejected",
            message: (error as Error).message,
          });
        }
      }
      return { files };
    },
  );
}
