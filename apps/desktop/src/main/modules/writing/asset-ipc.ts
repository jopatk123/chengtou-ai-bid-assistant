import { BrowserWindow, dialog, ipcMain, shell } from "electron";
import {
  deleteProjectAsset,
  listProjectAssets,
  projectAssetPath,
  replaceProjectAsset,
} from "./assets";
import { AssetGenerationRunner } from "./asset-generation";
import { AssetImageRunner } from "./asset-image-runner";
import type { renderMermaid } from "../../infra/render/mermaid-render";
import {
  forProject,
  listAcrossProjects,
  type IpcContext,
} from "../../infra/ipc/context";

/** 项目内图片：列出、按提示词生成、AI 配图、替换与打开。 */
export function registerAssetIpc(deps: {
  ctx: IpcContext;
  /** 图片生成运行器由入口创建，任务中心也要用它统计进行中的任务。 */
  assetImages: AssetImageRunner;
  renderMermaid: typeof renderMermaid;
}) {
  const { ctx, assetImages } = deps;
  const assetGeneration = new AssetGenerationRunner(deps.renderMermaid);
  const project = forProject(ctx);

  ipcMain.handle(
    "asset.list",
    project((folder, filter: unknown) => listProjectAssets(folder, filter)),
  );
  ipcMain.handle(
    "asset.generate",
    project((folder, assetId: unknown) =>
      assetGeneration.generate(folder, assetId),
    ),
  );
  ipcMain.handle(
    "asset.regenerate",
    project((folder, assetId: unknown, request: unknown) =>
      assetImages.regenerate(folder, assetId, request),
    ),
  );
  ipcMain.handle(
    "asset.cancelImageGeneration",
    project((folder, runId: unknown) => assetImages.cancel(folder, runId)),
  );
  ipcMain.handle("asset.listImageTasks", (_, id?: string) =>
    listAcrossProjects(
      ctx,
      id,
      (folder, projectId) => assetImages.list(folder, projectId),
      "无法读取项目的图片生成任务",
      (task) => task.startedAt,
    ),
  );
  ipcMain.handle(
    "asset.replace",
    async (event, id: string, assetId: unknown) => {
      const owner = BrowserWindow.fromWebContents(event.sender);
      if (!owner) throw new Error("项目窗口已关闭");
      const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
        title: "替换图片",
        properties: ["openFile"],
        filters: [
          {
            name: "图片",
            extensions: ["png", "jpg", "jpeg", "gif", "bmp", "webp"],
          },
        ],
      });
      if (canceled || !filePaths.length) return { status: "cancelled" };
      return replaceProjectAsset(ctx.projectFolder(id), assetId, filePaths[0]);
    },
  );
  ipcMain.handle(
    "asset.delete",
    project((folder, assetId: unknown) => deleteProjectAsset(folder, assetId)),
  );
  ipcMain.handle("asset.open", async (_, id: string, assetId: unknown) => {
    const path = projectAssetPath(ctx.projectFolder(id), assetId);
    if (!path) throw new Error("图片不存在");
    if (await shell.openPath(path)) throw new Error("无法打开图片。");
  });
}
