import { BrowserWindow, dialog, ipcMain } from "electron";
import type { WorkMode } from "@chengtou/contracts";
import { confirmAnalysis } from "../analysis/analysis-results";
import { confirmRange, previewRange } from "./working-range";
import { confirmScope, projectScopes } from "./bid-scopes";
import {
  activateOpenXmlProject,
  openXmlService,
} from "../../infra/openxml/session";
import type { ProjectStore } from "../../projects";
import { forProject, type IpcContext } from "../../infra/ipc/context";

/** 项目库：建立、打开、复制、重命名、归档、删除、切换投标模式，以及导入范围与解析确认。 */
export function registerProjectIpc(deps: {
  ctx: IpcContext;
  projects: ProjectStore;
  /** 切换投标模式前统计未结束的任务数；各领域把自己的任务表汇总到这里。 */
  countActiveTasks(projectId: string): number;
}) {
  const { ctx, projects } = deps;
  const project = forProject(ctx);

  ipcMain.handle("project.list", () => projects.list());
  ipcMain.handle("project.open", (_, id: string) => {
    const project = projects.open(id);
    // 单活动项目：切项目即换助手工作区，旧进程随下一次任务前关闭。
    if (project) activateOpenXmlProject(ctx.projectFolder(id));
    return project;
  });
  ipcMain.handle(
    "project.pingOpenXml",
    project(async (folder) => {
      const helper = openXmlService();
      if (!helper || helper.folder !== folder)
        throw new Error("请先打开当前项目。");
      return helper.ping();
    }),
  );
  ipcMain.handle("project.rename", (_, id: string, name: string) =>
    projects.rename(id, name),
  );
  ipcMain.handle("project.archive", (_, id: string, archived: boolean) =>
    projects.archive(id, archived),
  );
  ipcMain.handle("project.delete", (_, id: string, confirm: boolean) =>
    projects.remove(id, confirm),
  );
  ipcMain.handle(
    "project.create",
    (_, name: string, location?: string, mode?: WorkMode) =>
      projects.create(name, location, mode),
  );
  ipcMain.handle(
    "project.previewModeSwitch",
    (_, id: string, mode: WorkMode) => ({
      ...projects.previewModeSwitch(id, mode),
      activeTasks: deps.countActiveTasks(id),
    }),
  );
  ipcMain.handle("project.switchMode", (_, id: string, mode: WorkMode) => {
    const active = deps.countActiveTasks(id);
    if (active)
      throw new Error(
        `还有 ${active} 个任务未结束，请先在任务中心暂停或等待完成后再切换模式。`,
      );
    return projects.switchMode(id, mode);
  });
  ipcMain.handle("project.copy", (_, id: string, location?: string) =>
    projects.copy(id, location),
  );
  ipcMain.handle("project.openFolderAsCopy", (_, folder: string) =>
    projects.openFolderAsCopy(folder),
  );
  ipcMain.handle("project.chooseLocation", async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) throw new Error("项目窗口已关闭");
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "选择项目保存位置",
      properties: ["openDirectory", "createDirectory"],
    });
    return canceled || !filePaths.length ? null : filePaths[0];
  });
  ipcMain.handle("project.openFolder", async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) throw new Error("项目窗口已关闭");
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "打开项目文件夹",
      properties: ["openDirectory"],
    });
    if (canceled || !filePaths.length) return null;
    return projects.openFromFolder(filePaths[0]);
  });
  ipcMain.handle(
    "scope.previewRange",
    project((folder) => previewRange(folder)),
  );
  ipcMain.handle(
    "project.confirmImport",
    project((folder, token: string) => confirmRange(folder, token)),
  );
  ipcMain.handle(
    "project.confirmAnalysis",
    project(
      (
        folder,
        confirmation: import("@chengtou/contracts").AnalysisConfirmation,
      ) => confirmAnalysis(folder, confirmation),
    ),
  );
  ipcMain.handle(
    "scope.list",
    project((folder) => projectScopes(folder)),
  );
  ipcMain.handle(
    "scope.confirm",
    project((folder, revision: string, scopeId: string) =>
      confirmScope(folder, revision, scopeId),
    ),
  );
}
