import { liveText, liveImage, watchModels } from "./infra/ai/live-models";
import { TenderAgent } from "./modules/analysis/report";
import { OutlineReviewAiRunner } from "./modules/outline/outline-review-ai-runner";
import { FactDraftRunner } from "./modules/facts/fact-draft-runner";
import { SectionBatchRunner } from "./modules/writing/section-batch-runner";
import { SectionModelRunner } from "./modules/writing/section-model-runner";
import { SectionLengthRunner } from "./modules/writing/section-length-runner";
import { TextModelSettingsStore } from "./infra/config/text-model-settings";
import { BusinessFillRunner } from "./modules/business/business-fill-runner";
import { RuleTableDraftRunner } from "./modules/business/business-rule-table-runner";
import { TemplateClassifyRunner } from "./modules/template/template-classify-runner";
import { ImageModelSettingsStore } from "./infra/config/image-model-settings";
import { configureLibraryPath } from "./modules/library/library-location";
import { AssetImageRunner } from "./modules/writing/asset-image-runner";
import {
  closeMermaidRenderer,
  renderMermaid,
} from "./infra/render/mermaid-render";
import { ConsistencyModelRunner } from "./modules/writing/consistency-model-runner";
import createSourceWorker from "./modules/ingest/source-worker?nodeWorker";
import type { ImportResult } from "@chengtou/contracts";
import { ProjectStore } from "./projects";
import { closeOpenXml } from "./infra/openxml/session";
import { ConflictModelRunner } from "./modules/ingest/conflict-model-runner";
import { app, BrowserWindow, nativeTheme } from "electron";
import { join } from "node:path";
import { installApplicationMenu } from "./modules/settings/app-menu";
import { registerSettingsIpc } from "./modules/settings/ipc";
import { registerLibraryIpc } from "./modules/library/ipc";
import { registerAssetIpc } from "./modules/writing/asset-ipc";
import { registerExportIpc } from "./modules/export/ipc";
import { registerWritingIpc } from "./modules/writing/ipc";
import { registerFactsIpc } from "./modules/facts/ipc";
import { registerOutlineIpc } from "./modules/outline/ipc";
import { registerBusinessIpc } from "./modules/business/ipc";
import { registerTemplateIpc } from "./modules/template/ipc";
import { registerProjectIpc } from "./modules/project/ipc";
import { registerAnalysisIpc } from "./modules/analysis/ipc";
import { registerSourceIpc } from "./modules/ingest/ipc";

const WINDOW_BACKGROUND = { light: "#f2f4f5", dark: "#0f1417" } as const;

function runSourceWorker(
  workerData:
    | { folder: string; file: string }
    | { folder: string; action: "convert"; sourceId: string },
) {
  return new Promise<ImportResult | void>((resolve, reject) => {
    const worker = createSourceWorker({ workerData });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", () => reject(new Error("源文件任务已退出")));
  });
}

async function openWindow() {
  const isMac = process.platform === "darwin";
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    title: "城投 AI 投标助理",
    backgroundColor: nativeTheme.shouldUseDarkColors
      ? WINDOW_BACKGROUND.dark
      : WINDOW_BACKGROUND.light,
    ...(isMac && {
      titleBarStyle: "hiddenInset" as const,
      trafficLightPosition: { x: 16, y: 16 },
    }),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const stopWatching = watchModels((tasks) => {
    if (!window.isDestroyed() && !window.webContents.isDestroyed())
      window.webContents.send("model.activity", tasks);
  });
  window.once("closed", stopWatching);
  window.once("ready-to-show", () => window.show());
  // 隐藏的配图渲染窗口不算可见窗口：主窗口关闭后一并关掉，Windows 和 Linux 上应用才能退出。
  window.once("closed", () => {
    if (!BrowserWindow.getAllWindows().some((entry) => entry.isVisible()))
      closeMermaidRenderer();
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devUrl) {
    await window.loadURL(devUrl);
  } else {
    await window.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(async () => {
  installApplicationMenu();
  const userData = app.getPath("userData");
  const projects = new ProjectStore(
    join(userData, "projects"),
    join(userData, "config", "project-folders.json"),
    join(userData, "trash"),
  );
  const textModelSettings = new TextModelSettingsStore(
    join(userData, "config"),
    liveText("测试文本模型"),
  );
  const imageModelSettings = new ImageModelSettingsStore(
    join(userData, "config"),
    liveImage("测试生图"),
  );
  registerSettingsIpc({ textModelSettings, imageModelSettings });
  const libraryFile = join(userData, "library", "library.db");
  // 写作材料按计划引用从这里取知识分块，资料库跨项目共用一份。
  configureLibraryPath(libraryFile);
  registerLibraryIpc({
    libraryFile,
    projectFolder: (id: string) => projects.projectFolder(id),
    knowledgeUsage: (documentId: unknown) =>
      projects.knowledgeUsage(documentId),
    senderWindow: (event: Electron.IpcMainInvokeEvent) =>
      BrowserWindow.fromWebContents(event.sender),
  });
  const ipcCtx = {
    projectFolder: (id: string) => projects.projectFolder(id),
    senderWindow: (event: Electron.IpcMainInvokeEvent) =>
      BrowserWindow.fromWebContents(event.sender),
    listProjectIds: () => projects.listProjectIds(),
  };
  const assetImages = new AssetImageRunner(
    imageModelSettings,
    liveImage("AI 配图"),
  );
  registerAssetIpc({
    ctx: ipcCtx,
    assetImages,
    renderMermaid,
  });
  registerExportIpc({ ctx: ipcCtx, libraryFile, textModelSettings, liveText });
  const businessFill = new BusinessFillRunner(
    textModelSettings,
    liveText("商务填报"),
  );
  const ruleTableDraft = new RuleTableDraftRunner(
    textModelSettings,
    liveText("商务规则表"),
  );
  const templateClassify = new TemplateClassifyRunner(
    textModelSettings,
    liveText("模板分类"),
  );
  const modelRunner = new SectionModelRunner(
    textModelSettings,
    liveText("章节写作"),
  );
  const lengthRunner = new SectionLengthRunner(
    textModelSettings,
    liveText("章节字数调整"),
  );
  const batchRunner = new SectionBatchRunner(modelRunner, textModelSettings);
  const consistencyModelRunner = new ConsistencyModelRunner(
    textModelSettings,
    liveText("一致性检查"),
  );
  registerWritingIpc({
    ctx: ipcCtx,
    libraryFile,
    textModelSettings,
    liveText,
    modelRunner,
    lengthRunner,
    batchRunner,
    consistencyModelRunner,
  });
  const factDraftRunner = new FactDraftRunner(
    textModelSettings,
    liveText("项目事实提取"),
  );
  const reviewAiRunner = new OutlineReviewAiRunner(
    textModelSettings,
    liveText("目录复核"),
  );
  const tenderAgent = new TenderAgent(textModelSettings);
  const conflictModelRunner = new ConflictModelRunner(
    textModelSettings,
    liveText("文件冲突分析"),
  );
  registerFactsIpc({ ctx: ipcCtx, libraryFile, factDraftRunner });
  registerOutlineIpc({
    ctx: ipcCtx,
    textModelSettings,
    liveText,
    reviewAiRunner,
  });
  registerBusinessIpc({ ctx: ipcCtx, businessFill, ruleTableDraft });
  registerTemplateIpc({
    ctx: ipcCtx,
    textModelSettings,
    liveText,
    templateClassify,
  });
  /**
   * 切换投标模式前必须没有未结束的任务（FR-PRJ 模式切换规则）。
   * 各模块自己维护任务记录，这里只按终态判断——终态之外的一律算未结束。
   */
  function countActiveTasks(projectId: string): number {
    const folder = projects.projectFolder(projectId);
    const finished = new Set([
      "completed",
      "failed",
      "cancelled",
      "interrupted",
      "input_changed",
      "blocked",
    ]);
    return [
      modelRunner.list(folder, projectId),
      lengthRunner.list(folder, projectId),
      batchRunner.list(folder, projectId),
      factDraftRunner.list(folder, projectId),
      reviewAiRunner.list(folder, projectId),
      conflictModelRunner.list(folder, projectId),
      consistencyModelRunner.list(folder, projectId),
      assetImages.list(folder, projectId),
      templateClassify.list(folder),
      businessFill.list(folder),
    ]
      .flat()
      .filter((task) => !finished.has(task.status)).length;
  }
  registerProjectIpc({ ctx: ipcCtx, projects, countActiveTasks });
  registerAnalysisIpc({ ctx: ipcCtx, tenderAgent });
  registerSourceIpc({
    ctx: ipcCtx,
    projects,
    conflictModelRunner,
    runSourceWorker,
  });

  await openWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) void openWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
app.on("before-quit", () => {
  void closeOpenXml();
});
