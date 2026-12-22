import { checkWordQuality } from "./modules/export/word-quality";
import { finalPlan, applyFinalChanges } from "./modules/writing/final-repairs";
import { trialReview } from "./modules/writing/trial-review";
import { readFile as readWorkbook } from "node:fs/promises";
import { extractXlsxBlocks } from "./infra/content/xlsx-blocks";
import { assistSection } from "./modules/writing/section-assist";
import type { SectionAssistRequest } from "@chengtou/contracts";
import { locateFormatHeading } from "./modules/template/template-locate";
import { liveText, liveImage, watchModels } from "./infra/ai/live-models";
import { TenderAgent } from "./modules/analysis/report";
import {
  confirmSuboutline,
  readSuboutline,
} from "./modules/outline/suboutline";
import { readWritingOutline } from "./modules/outline/writing-outline";
import {
  readOutlineReview,
  saveOutlineReviewDisposition,
} from "./modules/outline/outline-review";
import { suggestChapter } from "./modules/outline/suggest-chapter";
import { suggestInitialOutline } from "./modules/outline/initial-outline";
import { OutlineReviewAiRunner } from "./modules/outline/outline-review-ai-runner";
import { FactDraftRunner } from "./modules/facts/fact-draft-runner";
import { adoptFactDraft } from "./modules/facts/fact-draft-adopt";
import {
  clearPersonSelection,
  deletePersonRequirement,
  listPersonCandidates,
  readPersonSelection,
  savePersonRequirement,
  selectPerson,
} from "./modules/facts/person-selection";
import { SectionBatchRunner } from "./modules/writing/section-batch-runner";
import { dismissFinishedTasks } from "./modules/writing/dismiss-finished-tasks";
import {
  taskLogFileName,
  writeTaskLogFile,
} from "./modules/writing/task-log-file";
import { SectionModelRunner } from "./modules/writing/section-model-runner";
import { SectionLengthRunner } from "./modules/writing/section-length-runner";
import { adoptSectionLength } from "./modules/writing/section-length-adopt";
import {
  isSectionLengthDirection,
  readSectionLengthMaterialReview,
} from "./modules/writing/section-length-material";
import { TextModelSettingsStore } from "./infra/config/text-model-settings";
import { ImageModelSettingsStore } from "./infra/config/image-model-settings";
import {
  getLibraryProfile,
  saveLibraryProfile,
} from "./modules/library/company-profile";
import {
  addLibraryAssets,
  deleteLibraryAsset,
  libraryAssetPath,
  listLibraryAssets,
} from "./modules/library/assets";
import {
  deleteLibraryCertificate,
  listLibraryCertificates,
  saveLibraryCertificate,
} from "./modules/library/certificates";
import {
  deleteLibraryEmployee,
  listLibraryEmployees,
  saveLibraryEmployee,
} from "./modules/library/employees";
import {
  deleteLibraryPerformance,
  listLibraryPerformances,
  saveLibraryPerformance,
} from "./modules/library/performances";
import {
  copyLibraryStyleTemplate,
  deleteLibraryStyleTemplate,
  listLibraryStyleTemplates,
  previewLibraryStyleTemplate,
  saveLibraryStyleTemplate,
} from "./modules/library/style-templates";
import { importStyleTemplateFromFile } from "./modules/library/style-template-import";
import {
  deleteKnowledgeDocument,
  getKnowledgeDocument,
  importKnowledgeDocuments,
  knowledgeDocumentPath,
  listKnowledgeDocuments,
  searchKnowledge,
} from "./modules/library/knowledge";
import {
  addProjectKnowledgeReference,
  listProjectKnowledgeReferences,
  removeProjectKnowledgeReference,
} from "./modules/library/knowledge-references";
import { configureLibraryPath } from "./modules/library/library-location";
import {
  deleteProjectAsset,
  listProjectAssets,
  projectAssetPath,
  replaceProjectAsset,
} from "./modules/writing/assets";
import { AssetGenerationRunner } from "./modules/writing/asset-generation";
import { AssetImageRunner } from "./modules/writing/asset-image-runner";
import {
  closeMermaidRenderer,
  renderMermaid,
} from "./infra/render/mermaid-render";
import type {
  ClearPersonSelectionRequest,
  DeletePersonRequirementRequest,
  SelectPersonRequest,
  AdoptFactDraftRequest,
  AdoptModelSectionRequest,
  AddendumDecisionKind,
  ConfirmSuboutlineRequest,
  ConfirmFactSheetRequest,
  DismissFinishedTasksResult,
  DraftExportMode,
  ExportTaskLogsResult,
  AdjustSectionLengthRequest,
  GenerateSectionModelRequest,
  RunFactDraftRequest,
  RunConsistencyModelRequest,
  RunSourceConflictModelRequest,
  SaveFactSheetRequest,
  SaveImageModelSettings,
  SaveTextModelSettings,
  SourceRole,
  VerifyFactItemsRequest,
  StartSectionBatchRequest,
  SaveOutlineReviewDispositionRequest,
  RunOutlineReviewAiRequest,
  PricingDeclaredInput,
  PricingItemInput,
  RunRuleTableDraftRequest,
  UpdateRuleTableCellInput,
} from "@chengtou/contracts";
import {
  confirmOutlineSelection,
  confirmSavedOutline,
  readOutlineSelection,
} from "./modules/outline/outline-confirmation";
import {
  confirmServicePeriod,
  readServicePeriod,
} from "./modules/facts/project-facts";
import {
  confirmFactSheet,
  readFactSheet,
  saveFactSheet,
  verifyFactItems,
} from "./modules/facts/fact-sheet";
import { readFactReferences } from "./modules/facts/fact-references";
import {
  readSectionWritingPlan,
  saveSectionWritingPlan,
} from "./modules/writing/section-plan";
import {
  readOfflineRehearsal,
  runOfflineRehearsal,
} from "./modules/writing/section-offline-rehearsal";
import { readSectionLayoutReport } from "./modules/writing/section-layout-report";
import {
  buildSectionWordPreview,
  writeSectionWordPreview,
} from "./modules/writing/section-word-preview";
import { readSectionModelMaterialReview } from "./modules/writing/section-model-material";
import { readSectionWritingContext } from "./modules/writing/section-context";
import { readWritingWordCount } from "./modules/writing/section-word-count";
import { readWritingConsistency } from "./modules/writing/consistency-ledger";
import { ConsistencyModelRunner } from "./modules/writing/consistency-model-runner";
import {
  adoptModelSectionCandidate,
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "./modules/writing/section-draft";
import {
  publishDraftExport,
  readDraftExportPage,
  resolveDraftExportStyle,
  draftDeliveryPath,
  verifiedDraftExportPath,
} from "./modules/export/draft-export-file";
import {
  readOutlineDraft,
  saveOutlineDraft,
} from "./modules/outline/outline-draft";
import { extractTemplateFromTender } from "./modules/template/template-extract";
import { importTemplateDraft } from "./modules/template/template-import";
import {
  confirmTemplate,
  mergeTemplateFields,
  previewTemplateChapter,
  reopenTemplate,
  setTemplateFieldNa,
  splitTemplateField,
  updateTemplateField,
} from "./modules/template/template-field-edit";
import {
  resolveBusinessAuthorities,
  reviewBusinessField,
  setBusinessFieldNa,
  setBusinessFieldValue,
} from "./modules/business/business-fill";
import {
  confirmPricing,
  deletePricingItem,
  readPricing,
  savePricingItem,
  appendPricingItems,
  setPricingDeclared,
} from "./modules/business/business-pricing";
import { BusinessFillRunner } from "./modules/business/business-fill-runner";
import { buildBusinessFilledDraft } from "./modules/business/business-fill-docx";
import {
  buildRuleTables,
  confirmRuleTables,
  readRuleTableDraftMaterial,
  readRuleTables,
  reviewRuleTable,
  updateRuleTableCell,
} from "./modules/business/business-rule-tables";
import { RuleTableDraftRunner } from "./modules/business/business-rule-table-runner";
import { withProject } from "./infra/db/project-transaction";
import { rescanTemplateFields } from "./modules/template/template-field-store";
import { TemplateClassifyRunner } from "./modules/template/template-classify-runner";
import { readTemplateSummary } from "./modules/template/template-read";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "./modules/outline/outline-score-mapping";
import {
  responseRequirements,
  runResponseRequirements,
} from "./response-requirements";
import { outlineCandidates } from "./modules/outline/outline-candidates";
import {
  projectOverview,
  runProjectOverview,
} from "./modules/project/project-overview";
import {
  editProjectInfo,
  editAnalysisFields,
  confirmAnalysis,
  saveManualConclusion,
} from "./modules/analysis/analysis-results";
import type {
  ProjectInfoEdit,
  SectionBodyEditRequest,
  SaveSectionPlanRequest,
  OfflineRehearsalRequest,
  EditableFieldKey,
  AnalysisFieldEdit,
  AnalysisConfirmation,
  ManualConclusionRequest,
  AnalysisRunVersion,
  WorkMode,
  RunTemplateClassifyRequest,
  RunBusinessFillRequest,
  TemplateFieldPatch,
} from "@chengtou/contracts";
import { purchaser, runPurchaser } from "./modules/analysis/purchaser";
import { delivery, runDelivery } from "./delivery";
import {
  technicalScores,
  runTechnicalScores,
} from "./modules/outline/technical-scores";
import { projectInfo, runProjectInfo } from "./modules/project/project-info";
import { previewRange, confirmRange } from "./modules/project/working-range";
import { projectScopes, confirmScope } from "./modules/project/bid-scopes";
import createSourceWorker from "./modules/ingest/source-worker?nodeWorker";
import type {
  ImportResult,
  SourceImportItem,
  SaveOutlineDraftRequest,
  SaveOutlineScoreMappingRequest,
} from "@chengtou/contracts";
import { ProjectStore } from "./projects";
import { removeSource } from "./modules/ingest/source-removal";
import { setSourceRole } from "./modules/ingest/project-sources";
import { SOURCE_EXTENSIONS } from "./modules/ingest/source-format";
import {
  activateOpenXmlProject,
  closeOpenXml,
  openXmlService,
} from "./infra/openxml/session";
import {
  decideAddendumConflict,
  listAddendumConflicts,
} from "./modules/analysis/addendum-conflicts";
import { ConflictModelRunner } from "./modules/ingest/conflict-model-runner";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
} from "electron";
import { basename, join, relative } from "node:path";
import { businessDeliveryPath } from "./modules/export/draft-delivery";
import { installApplicationMenu } from "./modules/settings/app-menu";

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
  ipcMain.handle("settings.readTextModel", () => textModelSettings.read());
  ipcMain.handle(
    "settings.saveTextModel",
    (_, request: SaveTextModelSettings) => textModelSettings.save(request),
  );
  ipcMain.handle("settings.testTextModel", (_, revision: string) =>
    textModelSettings.test(revision),
  );
  const imageModelSettings = new ImageModelSettingsStore(
    join(userData, "config"),
    liveImage("测试生图"),
  );
  ipcMain.handle("settings.readImageModel", () => imageModelSettings.read());
  ipcMain.handle(
    "settings.saveImageModel",
    (_, request: SaveImageModelSettings) => imageModelSettings.save(request),
  );
  ipcMain.handle("settings.testImageModel", (_, revision: string) =>
    imageModelSettings.test(revision),
  );
  const libraryFile = join(userData, "library", "library.db");
  // 写作材料按计划引用从这里取知识分块，资料库跨项目共用一份。
  configureLibraryPath(libraryFile);
  ipcMain.handle("library.getProfile", () => getLibraryProfile(libraryFile));
  ipcMain.handle("library.saveProfile", (_, request: unknown) =>
    saveLibraryProfile(libraryFile, request),
  );
  ipcMain.handle("library.listCertificates", () =>
    listLibraryCertificates(libraryFile),
  );
  ipcMain.handle("library.saveCertificate", (_, request: unknown) =>
    saveLibraryCertificate(libraryFile, request),
  );
  ipcMain.handle("library.deleteCertificate", (_, certificateId: unknown) =>
    deleteLibraryCertificate(libraryFile, certificateId),
  );
  ipcMain.handle("library.listEmployees", () =>
    listLibraryEmployees(libraryFile),
  );
  ipcMain.handle("library.saveEmployee", (_, request: unknown) =>
    saveLibraryEmployee(libraryFile, request),
  );
  ipcMain.handle("library.deleteEmployee", (_, employeeId: unknown) =>
    deleteLibraryEmployee(libraryFile, employeeId),
  );
  ipcMain.handle("library.listPerformances", () =>
    listLibraryPerformances(libraryFile),
  );
  ipcMain.handle("library.savePerformance", (_, request: unknown) =>
    saveLibraryPerformance(libraryFile, request),
  );
  ipcMain.handle("library.deletePerformance", (_, performanceId: unknown) =>
    deleteLibraryPerformance(libraryFile, performanceId),
  );
  ipcMain.handle("library.listAssets", () => listLibraryAssets(libraryFile));
  ipcMain.handle("library.addAsset", async (event, request: unknown) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) throw new Error("资料库窗口已关闭");
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "导入证件图片",
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "图片与证明文件",
          extensions: ["jpg", "jpeg", "png", "webp", "pdf"],
        },
      ],
    });
    if (canceled || !filePaths.length) return { status: "cancelled" };
    const body = typeof request === "object" && request !== null ? request : {};
    return addLibraryAssets(libraryFile, { ...body, paths: filePaths });
  });
  ipcMain.handle("library.deleteAsset", (_, assetId: unknown) =>
    deleteLibraryAsset(libraryFile, assetId),
  );
  ipcMain.handle("library.openAsset", async (_, assetId: unknown) => {
    const path = libraryAssetPath(libraryFile, assetId);
    if (!path) throw new Error("图片不存在");
    await shell.openPath(path);
  });
  ipcMain.handle("library.listKnowledge", () =>
    listKnowledgeDocuments(libraryFile),
  );
  ipcMain.handle("library.searchKnowledge", (_, request: unknown) =>
    searchKnowledge(libraryFile, request),
  );
  ipcMain.handle("library.getKnowledge", (_, documentId: unknown) =>
    getKnowledgeDocument(libraryFile, documentId),
  );
  ipcMain.handle("library.importKnowledge", async (event, request: unknown) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) throw new Error("资料库窗口已关闭");
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "导入知识库文档",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "知识库文档", extensions: ["docx", "md", "txt"] }],
    });
    if (canceled || !filePaths.length) return { status: "cancelled" };
    return importKnowledgeDocuments(libraryFile, request, filePaths);
  });
  ipcMain.handle("library.knowledgeUsage", (_, documentId: unknown) =>
    projects.knowledgeUsage(documentId),
  );
  ipcMain.handle("library.deleteKnowledge", (_, documentId: unknown) =>
    deleteKnowledgeDocument(libraryFile, documentId),
  );
  ipcMain.handle("library.openKnowledge", async (_, documentId: unknown) => {
    const path = knowledgeDocumentPath(libraryFile, documentId);
    if (!path) throw new Error("知识文档不存在");
    if (await shell.openPath(path)) throw new Error("无法打开知识原件");
  });
  ipcMain.handle("library.listProjectKnowledge", (_, projectId: string) =>
    listProjectKnowledgeReferences(
      projects.projectFolder(projectId),
      libraryFile,
    ),
  );
  ipcMain.handle(
    "library.addProjectKnowledge",
    (_, projectId: string, documentId: unknown) =>
      addProjectKnowledgeReference(
        projects.projectFolder(projectId),
        libraryFile,
        documentId,
      ),
  );
  ipcMain.handle(
    "library.removeProjectKnowledge",
    (_, projectId: string, documentId: unknown) =>
      removeProjectKnowledgeReference(
        projects.projectFolder(projectId),
        documentId,
      ),
  );
  ipcMain.handle("library.listStyles", () =>
    listLibraryStyleTemplates(libraryFile),
  );
  ipcMain.handle("library.importStyle", async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) throw new Error("资料库窗口已关闭");
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "从 Word 文件导入样式",
      properties: ["openFile"],
      filters: [{ name: "Word 文档", extensions: ["docx"] }],
    });
    if (canceled || !filePaths.length) return { status: "canceled" };
    return importStyleTemplateFromFile(filePaths[0]);
  });
  ipcMain.handle("library.saveStyle", (_, request: unknown) =>
    saveLibraryStyleTemplate(libraryFile, request),
  );
  ipcMain.handle("library.copyStyle", (_, styleId: unknown) =>
    copyLibraryStyleTemplate(libraryFile, styleId),
  );
  ipcMain.handle("library.deleteStyle", (_, styleId: unknown) =>
    deleteLibraryStyleTemplate(libraryFile, styleId),
  );
  ipcMain.handle("library.previewStyle", async (_, styleId: unknown) => {
    const result = await previewLibraryStyleTemplate(libraryFile, styleId);
    if (result.status !== "ready") return result;
    // 预览是本机生成的 DOCX，交给系统默认的办公软件打开。
    return (await shell.openPath(result.path)) === ""
      ? result
      : { status: "open_failed", path: result.path };
  });
  ipcMain.handle("asset.list", (_, id: string, filter: unknown) =>
    listProjectAssets(projects.projectFolder(id), filter),
  );
  const assetGeneration = new AssetGenerationRunner(renderMermaid);
  ipcMain.handle("asset.generate", (_, id: string, assetId: unknown) =>
    assetGeneration.generate(projects.projectFolder(id), assetId),
  );
  const assetImages = new AssetImageRunner(
    imageModelSettings,
    liveImage("AI 配图"),
  );
  ipcMain.handle(
    "asset.regenerate",
    (_, id: string, assetId: unknown, request: unknown) =>
      assetImages.regenerate(projects.projectFolder(id), assetId, request),
  );
  ipcMain.handle(
    "asset.cancelImageGeneration",
    (_, id: string, runId: unknown) =>
      assetImages.cancel(projects.projectFolder(id), runId),
  );
  ipcMain.handle("asset.listImageTasks", (_, id?: string) => {
    if (id !== undefined)
      return assetImages.list(projects.projectFolder(id), id);
    return projects
      .listProjectIds()
      .flatMap((id) => {
        try {
          return assetImages.list(projects.projectFolder(id), id);
        } catch {
          console.warn("无法读取项目的图片生成任务", id);
          return [];
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  });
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
      return replaceProjectAsset(
        projects.projectFolder(id),
        assetId,
        filePaths[0],
      );
    },
  );
  ipcMain.handle("asset.delete", (_, id: string, assetId: unknown) =>
    deleteProjectAsset(projects.projectFolder(id), assetId),
  );
  ipcMain.handle("asset.open", async (_, id: string, assetId: unknown) => {
    const path = projectAssetPath(projects.projectFolder(id), assetId);
    if (!path) throw new Error("图片不存在");
    if (await shell.openPath(path)) throw new Error("无法打开图片。");
  });
  ipcMain.handle("outline.readScoreMappings", (_, id: string) =>
    readOutlineScoreMappings(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "outline.saveScoreMapping",
    (_, id: string, request: SaveOutlineScoreMappingRequest) =>
      saveOutlineScoreMapping(projects.projectFolder(id), request),
  );
  ipcMain.handle(
    "export.wordQuality",
    async (_, id: string, snapshotId: string, mode?: DraftExportMode) =>
      checkWordQuality(
        await verifiedDraftExportPath(
          projects.projectFolder(id),
          snapshotId,
          mode,
        ),
      ),
  );
  ipcMain.handle("export.finalPlan", (_, id) =>
    finalPlan(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "export.trialReview",
    (_, id, key, scoreId, revision, previousGap) =>
      trialReview(
        projects.projectFolder(id),
        key,
        scoreId,
        revision,
        textModelSettings,
        liveText("模拟评审"),
        previousGap,
      ),
  );
  ipcMain.handle("export.applyFinalChanges", (_, id, key, changes) =>
    applyFinalChanges(projects.projectFolder(id), key, changes),
  );
  ipcMain.handle("export.readDraft", (_, id: string, styleId?: string) =>
    readDraftExportPage(projects.projectFolder(id), { libraryFile, styleId }),
  );
  ipcMain.handle(
    "export.publishDraft",
    (
      _,
      id: string,
      reviewKey: string,
      styleId?: string,
      mode?: DraftExportMode,
    ) =>
      publishDraftExport(projects.projectFolder(id), reviewKey, {
        libraryFile,
        styleId,
        mode,
      }),
  );
  ipcMain.handle(
    "export.revealDraft",
    async (_, id: string, snapshotId: string, mode?: DraftExportMode) => {
      const path = await draftDeliveryPath(
        projects.projectFolder(id),
        snapshotId,
        mode,
      );
      shell.showItemInFolder(path);
    },
  );
  ipcMain.handle(
    "export.openDraft",
    async (_, id: string, snapshotId: string, mode?: DraftExportMode) => {
      const path = await draftDeliveryPath(
        projects.projectFolder(id),
        snapshotId,
        mode,
      );
      // 导出件交给系统默认的办公软件打开。
      return (await shell.openPath(path)) === ""
        ? { status: "opened" }
        : { status: "open_failed" };
    },
  );
  ipcMain.handle(
    "writing.readSectionContext",
    (_, id: string, chapterId: string) =>
      readSectionWritingContext(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle(
    "writing.previewSectionWord",
    async (_, id: string, chapterId: string, styleId?: string) => {
      const style = resolveDraftExportStyle({ libraryFile, styleId });
      if (style === null) return { status: "style_required" as const };
      const folder = projects.projectFolder(id);
      const preview = await buildSectionWordPreview(
        folder,
        chapterId,
        style ?? null,
      );
      if (preview.status !== "ready") return preview;
      const path = writeSectionWordPreview(folder, chapterId, preview.contents);
      // 预览件交给系统默认的办公软件打开，打不开时给出路径。
      return (await shell.openPath(path)) === ""
        ? { status: "opened" as const }
        : { status: "open_failed" as const, path };
    },
  );
  ipcMain.handle(
    "writing.readSectionLayout",
    (_, id: string, chapterId: string) =>
      readSectionLayoutReport(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle(
    "writing.readSectionModelMaterial",
    (_, id: string, chapterId: string) =>
      readSectionModelMaterialReview(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle(
    "writing.assistSection",
    (_, id: string, chapterId: string, request: SectionAssistRequest) =>
      assistSection(
        projects.projectFolder(id),
        chapterId,
        request,
        textModelSettings,
        liveText("正文审校"),
      ),
  );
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
  ipcMain.handle("writing.listModelTasks", (_, id?: string) => {
    if (id !== undefined)
      return modelRunner.list(projects.projectFolder(id), id);
    return projects
      .listProjectIds()
      .flatMap((id) => {
        try {
          return modelRunner.list(projects.projectFolder(id), id);
        } catch {
          console.warn("无法读取项目的模型任务", id);
          return [];
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  });
  ipcMain.handle(
    "writing.readSectionModelRun",
    (_, id: string, chapterId: string) =>
      modelRunner.read(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle(
    "writing.generateSectionModel",
    (_, id: string, chapterId: string, request: GenerateSectionModelRequest) =>
      modelRunner.generate(projects.projectFolder(id), chapterId, request),
  );
  ipcMain.handle(
    "writing.adoptSectionModel",
    (_, id: string, chapterId: string, request: AdoptModelSectionRequest) =>
      adoptModelSectionCandidate(
        projects.projectFolder(id),
        chapterId,
        request,
      ),
  );
  ipcMain.handle(
    "writing.cancelSectionModel",
    (_, id: string, chapterId: string, runId: string) =>
      modelRunner.cancel(projects.projectFolder(id), chapterId, runId),
  );
  const lengthRunner = new SectionLengthRunner(
    textModelSettings,
    liveText("章节字数调整"),
  );
  ipcMain.handle(
    "writing.readLengthAdjust",
    (_, id: string, chapterId: string) =>
      lengthRunner.read(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle(
    "writing.readLengthMaterial",
    (_, id: string, chapterId: string, direction: unknown) => {
      if (!isSectionLengthDirection(direction))
        throw new Error("字数调整方向无效。");
      return readSectionLengthMaterialReview(
        projects.projectFolder(id),
        chapterId,
        direction,
      );
    },
  );
  ipcMain.handle(
    "writing.adjustLength",
    (_, id: string, chapterId: string, request: AdjustSectionLengthRequest) =>
      lengthRunner.adjust(projects.projectFolder(id), chapterId, request),
  );
  ipcMain.handle(
    "writing.adoptLengthAdjust",
    (_, id: string, chapterId: string, request: AdoptModelSectionRequest) =>
      adoptSectionLength(projects.projectFolder(id), chapterId, request),
  );
  ipcMain.handle(
    "writing.cancelLengthAdjust",
    (_, id: string, chapterId: string, runId: string) =>
      lengthRunner.cancel(projects.projectFolder(id), chapterId, runId),
  );
  ipcMain.handle("writing.listLengthTasks", (_, id?: string) => {
    if (id !== undefined)
      return lengthRunner.list(projects.projectFolder(id), id);
    return projects
      .listProjectIds()
      .flatMap((id) => {
        try {
          return lengthRunner.list(projects.projectFolder(id), id);
        } catch {
          console.warn("无法读取项目的字数调整任务", id);
          return [];
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  });
  const batchRunner = new SectionBatchRunner(modelRunner, textModelSettings);
  ipcMain.handle("writing.readSectionBatchPreview", (_, id: string) =>
    batchRunner.preview(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "writing.readSectionBatch",
    (_, id: string, batchId?: string) =>
      batchRunner.read(projects.projectFolder(id), batchId),
  );
  ipcMain.handle(
    "writing.startSectionBatch",
    (_, id: string, request: StartSectionBatchRequest) =>
      batchRunner.start(projects.projectFolder(id), request),
  );
  ipcMain.handle(
    "writing.pauseSectionBatch",
    (_, id: string, batchId: string) =>
      batchRunner.pause(projects.projectFolder(id), batchId),
  );
  ipcMain.handle(
    "writing.resumeSectionBatch",
    (_, id: string, batchId: string) =>
      batchRunner.resume(projects.projectFolder(id), batchId),
  );
  ipcMain.handle(
    "writing.cancelSectionBatch",
    (_, id: string, batchId: string) =>
      batchRunner.cancel(projects.projectFolder(id), batchId),
  );
  ipcMain.handle(
    "writing.retrySectionBatchItem",
    (_, id: string, batchId: string, chapterId: string) =>
      batchRunner.retry(projects.projectFolder(id), batchId, chapterId),
  );
  ipcMain.handle("writing.listBatchTasks", (_, id?: string) => {
    if (id !== undefined)
      return batchRunner.list(projects.projectFolder(id), id);
    return projects
      .listProjectIds()
      .flatMap((id) => {
        try {
          return batchRunner.list(projects.projectFolder(id), id);
        } catch {
          console.warn("无法读取项目的批量任务", id);
          return [];
        }
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });
  ipcMain.handle(
    "writing.dismissFinishedTasks",
    (): DismissFinishedTasksResult => {
      let dismissed = 0;
      let skipped = 0;
      for (const id of projects.listProjectIds()) {
        try {
          dismissed += dismissFinishedTasks(projects.projectFolder(id));
        } catch (error) {
          skipped += 1;
          console.warn("无法清理项目的任务记录", id, error);
        }
      }
      return { dismissed, skipped };
    },
  );
  ipcMain.handle(
    "writing.exportTaskLogs",
    async (event, contents: unknown): Promise<ExportTaskLogsResult> => {
      const owner = BrowserWindow.fromWebContents(event.sender);
      if (!owner) throw new Error("任务中心窗口已关闭");
      const { canceled, filePath } = await dialog.showSaveDialog(owner, {
        title: "导出任务日志",
        defaultPath: join(
          app.getPath("documents"),
          taskLogFileName(new Date()),
        ),
        filters: [{ name: "文本文件", extensions: ["txt"] }],
      });
      if (canceled || !filePath) return { status: "cancelled" };
      await writeTaskLogFile(filePath, contents);
      return { status: "saved", path: filePath };
    },
  );
  ipcMain.handle(
    "writing.readOfflineRehearsal",
    (_, id: string, chapterId: string) =>
      readOfflineRehearsal(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle(
    "writing.runOfflineRehearsal",
    (_, id: string, chapterId: string, request: OfflineRehearsalRequest) =>
      runOfflineRehearsal(projects.projectFolder(id), chapterId, request),
  );
  ipcMain.handle(
    "writing.readSectionPlan",
    (_, id: string, chapterId: string) =>
      readSectionWritingPlan(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle("writing.readWordCount", (_, id: string) =>
    readWritingWordCount(projects.projectFolder(id)),
  );
  ipcMain.handle("writing.readConsistency", (_, id: string) =>
    readWritingConsistency(projects.projectFolder(id)),
  );
  const consistencyModelRunner = new ConsistencyModelRunner(
    textModelSettings,
    liveText("一致性检查"),
  );
  ipcMain.handle("writing.readConsistencyModel", (_, id: string) =>
    consistencyModelRunner.read(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "writing.runConsistencyModel",
    (_, id: string, request: RunConsistencyModelRequest) =>
      consistencyModelRunner.run(projects.projectFolder(id), request),
  );
  ipcMain.handle(
    "writing.cancelConsistencyModel",
    (_, id: string, runId: string) =>
      consistencyModelRunner.cancel(projects.projectFolder(id), runId),
  );
  ipcMain.handle("writing.listConsistencyModelTasks", (_, id?: string) => {
    if (id !== undefined)
      return consistencyModelRunner.list(projects.projectFolder(id), id);
    return projects
      .listProjectIds()
      .flatMap((id) => {
        try {
          return consistencyModelRunner.list(projects.projectFolder(id), id);
        } catch {
          console.warn("无法读取项目的一致性核对任务", id);
          return [];
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  });
  ipcMain.handle(
    "writing.saveSectionPlan",
    (_, id: string, chapterId: string, request: SaveSectionPlanRequest) =>
      saveSectionWritingPlan(projects.projectFolder(id), chapterId, request),
  );
  ipcMain.handle(
    "writing.readSectionDraft",
    (_, id: string, chapterId: string) =>
      readSectionDraft(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle(
    "writing.generateSectionCandidate",
    (_, id: string, chapterId: string, basisKey: string) => {
      generateSectionCandidate(projects.projectFolder(id), chapterId, basisKey);
    },
  );
  ipcMain.handle(
    "writing.adoptSectionCandidate",
    (
      _,
      id: string,
      chapterId: string,
      candidateId: string,
      expectedBodyId: string | null,
    ) => {
      adoptSectionCandidate(
        projects.projectFolder(id),
        chapterId,
        candidateId,
        expectedBodyId,
      );
    },
  );
  ipcMain.handle(
    "writing.saveSectionBodyEdit",
    (_, id: string, chapterId: string, request: SectionBodyEditRequest) => {
      saveSectionBodyEdit(projects.projectFolder(id), chapterId, request);
    },
  );
  ipcMain.handle("facts.readServicePeriod", (_, id: string) =>
    readServicePeriod(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "facts.confirmServicePeriod",
    (_, id: string, reviewKey: string) => {
      confirmServicePeriod(projects.projectFolder(id), reviewKey);
    },
  );
  ipcMain.handle("facts.get", (_, id: string) =>
    readFactSheet(projects.projectFolder(id)),
  );
  ipcMain.handle("facts.readReferences", (_, id: string) =>
    readFactReferences(projects.projectFolder(id)),
  );
  ipcMain.handle("facts.save", (_, id: string, request: SaveFactSheetRequest) =>
    saveFactSheet(projects.projectFolder(id), request),
  );
  ipcMain.handle(
    "facts.confirm",
    (_, id: string, request: ConfirmFactSheetRequest) =>
      confirmFactSheet(projects.projectFolder(id), request),
  );
  ipcMain.handle(
    "facts.verify",
    (_, id: string, request: VerifyFactItemsRequest) =>
      verifyFactItems(projects.projectFolder(id), request),
  );
  ipcMain.handle("facts.readPersonSelection", (_, id: string) =>
    readPersonSelection(projects.projectFolder(id), libraryFile),
  );
  ipcMain.handle(
    "facts.listPersonCandidates",
    (_, id: string, requirementId: string) =>
      listPersonCandidates(
        projects.projectFolder(id),
        libraryFile,
        requirementId,
      ),
  );
  ipcMain.handle(
    "facts.savePersonRequirement",
    (_, id: string, request: unknown) =>
      savePersonRequirement(projects.projectFolder(id), libraryFile, request),
  );
  ipcMain.handle(
    "facts.deletePersonRequirement",
    (_, id: string, request: DeletePersonRequirementRequest) =>
      deletePersonRequirement(projects.projectFolder(id), libraryFile, request),
  );
  ipcMain.handle(
    "facts.selectPerson",
    (_, id: string, request: SelectPersonRequest) =>
      selectPerson(projects.projectFolder(id), libraryFile, request),
  );
  ipcMain.handle(
    "facts.clearPersonSelection",
    (_, id: string, request: ClearPersonSelectionRequest) =>
      clearPersonSelection(projects.projectFolder(id), libraryFile, request),
  );
  const factDraftRunner = new FactDraftRunner(
    textModelSettings,
    liveText("项目事实提取"),
  );
  ipcMain.handle("facts.readDraft", (_, id: string) =>
    factDraftRunner.read(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "facts.runDraft",
    (_, id: string, request: RunFactDraftRequest) =>
      factDraftRunner.run(projects.projectFolder(id), request),
  );
  ipcMain.handle("facts.cancelDraft", (_, id: string, runId: string) =>
    factDraftRunner.cancel(projects.projectFolder(id), runId),
  );
  ipcMain.handle("facts.listDraftTasks", (_, id?: string) => {
    if (id !== undefined)
      return factDraftRunner.list(projects.projectFolder(id), id);
    return projects
      .listProjectIds()
      .flatMap((id) => {
        try {
          return factDraftRunner.list(projects.projectFolder(id), id);
        } catch {
          console.warn("无法读取项目的事实起草任务", id);
          return [];
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  });
  ipcMain.handle(
    "facts.adoptDraft",
    (_, id: string, request: AdoptFactDraftRequest) =>
      adoptFactDraft(projects.projectFolder(id), request),
  );
  ipcMain.handle("outline.readSuboutline", (_, id: string, rootId: string) =>
    readSuboutline(projects.projectFolder(id), rootId),
  );
  ipcMain.handle(
    "outline.confirmSuboutline",
    (_, id: string, rootId: string, request: ConfirmSuboutlineRequest) =>
      confirmSuboutline(projects.projectFolder(id), rootId, request),
  );
  ipcMain.handle("outline.readWritingOutline", (_, id: string) =>
    readWritingOutline(projects.projectFolder(id)),
  );
  ipcMain.handle("outline.readReview", (_, id: string) =>
    readOutlineReview(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "outline.suggestChapter",
    (
      _,
      id: string,
      rootId: string,
      confirmationId: string,
      snapshotId: string | null,
      revision: string,
    ) => {
      const selected = textModelSettings.select(revision);
      if (selected.status !== "ready")
        throw new Error("文本模型配置已变化，请刷新。");
      return suggestChapter(
        projects.projectFolder(id),
        rootId,
        confirmationId,
        snapshotId,
        selected.model,
        liveText("细化章节"),
      );
    },
  );
  ipcMain.handle(
    "outline.suggestInitial",
    (
      _,
      id: string,
      revision: string,
      settingsRevision: string,
      adjustment?: import("@chengtou/contracts").OutlineAdjustment,
    ) => {
      const selected = textModelSettings.select(settingsRevision);
      if (selected.status !== "ready")
        throw new Error("文本模型未配置或配置已改变，请刷新。");
      return suggestInitialOutline(
        projects.projectFolder(id),
        revision,
        selected.model,
        liveText("生成目录"),
        adjustment,
      );
    },
  );
  const reviewAiRunner = new OutlineReviewAiRunner(
    textModelSettings,
    liveText("目录复核"),
  );
  ipcMain.handle("outline.readReviewAi", (_, id: string) =>
    reviewAiRunner.read(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "outline.runReviewAi",
    (_, id: string, request: RunOutlineReviewAiRequest) =>
      reviewAiRunner.run(projects.projectFolder(id), request),
  );
  ipcMain.handle("outline.cancelReviewAi", (_, id: string, runId: string) =>
    reviewAiRunner.cancel(projects.projectFolder(id), runId),
  );
  ipcMain.handle("outline.listReviewAiTasks", (_, id?: string) => {
    if (id !== undefined)
      return reviewAiRunner.list(projects.projectFolder(id), id);
    return projects
      .listProjectIds()
      .flatMap((id) => {
        try {
          return reviewAiRunner.list(projects.projectFolder(id), id);
        } catch {
          console.warn("无法读取项目的目录审核任务", id);
          return [];
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  });
  ipcMain.handle(
    "outline.saveReviewDisposition",
    (_, id: string, request: SaveOutlineReviewDispositionRequest) =>
      saveOutlineReviewDisposition(projects.projectFolder(id), request),
  );
  ipcMain.handle("outline.readSelection", (_, id: string) =>
    readOutlineSelection(projects.projectFolder(id), true),
  );
  ipcMain.handle(
    "outline.confirmSelection",
    (_, id: string, reviewKey: string, workspaceKey?: string) => {
      confirmOutlineSelection(
        projects.projectFolder(id),
        reviewKey,
        workspaceKey,
      );
    },
  );
  ipcMain.handle("outline.readDraft", (_, id: string) =>
    readOutlineDraft(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "outline.saveDraft",
    (_, id: string, request: SaveOutlineDraftRequest) =>
      saveOutlineDraft(
        projects.projectFolder(id),
        request,
        request.confirmOnSave && request.replaceKey
          ? confirmSavedOutline
          : undefined,
      ),
  );
  ipcMain.on(
    "outline.flushDraft",
    (event, id: string, request: SaveOutlineDraftRequest) => {
      try {
        event.returnValue = saveOutlineDraft(
          projects.projectFolder(id),
          request,
        );
      } catch {
        event.returnValue = { status: "failed" };
      }
    },
  );
  ipcMain.on("outline.discardOnClose", (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    event.returnValue =
      !!owner &&
      dialog.showMessageBoxSync(owner, {
        type: "warning",
        message: "目录还有未保存的修改",
        detail: "可以返回工作台继续处理，或放弃这些修改并关闭窗口。",
        buttons: ["返回工作台", "放弃未保存选章"],
        defaultId: 0,
        cancelId: 0,
      }) === 1;
  });
  ipcMain.handle(
    "outline.candidates",
    (_, id: string, scopeVersion: number, confirmedAt: string) =>
      outlineCandidates(projects.projectFolder(id), scopeVersion, confirmedAt),
  );
  ipcMain.handle("project.list", () => projects.list());
  ipcMain.handle("project.open", (_, id: string) => {
    const project = projects.open(id);
    // 单活动项目：切项目即换助手工作区，旧进程随下一次任务前关闭。
    if (project) activateOpenXmlProject(projects.projectFolder(id));
    return project;
  });
  ipcMain.handle("template.scanFields", (_, id: string) =>
    rescanTemplateFields(projects.projectFolder(id)),
  );
  ipcMain.handle("business.readFill", (_, id: string) =>
    businessFill.read(projects.projectFolder(id)),
  );
  ipcMain.handle("business.readFillMaterial", (_, id: string) =>
    businessFill.material(projects.projectFolder(id)),
  );
  ipcMain.handle("business.resolveAuthorities", (_, id: string) => {
    const folder = projects.projectFolder(id);
    withProject(folder, (db) => resolveBusinessAuthorities(folder, db));
    return businessFill.read(folder);
  });
  ipcMain.handle(
    "business.runFill",
    (_, id: string, request: RunBusinessFillRequest) =>
      businessFill.run(projects.projectFolder(id), request),
  );
  ipcMain.handle("business.cancelFill", (_, id: string, runId: string) =>
    businessFill.cancel(projects.projectFolder(id), runId),
  );
  ipcMain.handle(
    "business.setFieldValue",
    (_, id: string, fieldId: string, value: string | null) =>
      setBusinessFieldValue(projects.projectFolder(id), fieldId, value),
  );
  ipcMain.handle(
    "business.setFieldNa",
    (_, id: string, fieldId: string, reason: string | null) =>
      setBusinessFieldNa(projects.projectFolder(id), fieldId, reason),
  );
  ipcMain.handle("business.reviewField", (_, id: string, fieldId: string) =>
    reviewBusinessField(projects.projectFolder(id), fieldId),
  );
  ipcMain.handle("business.readPricing", (_, id: string) =>
    readPricing(projects.projectFolder(id)),
  );
  ipcMain.handle("business.pickPricingWorkbook", async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) return null;
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "选择报价清单",
      properties: ["openFile"],
      filters: [{ name: "Excel", extensions: ["xlsx"] }],
    });
    if (canceled || !filePaths.length) return null;
    return extractXlsxBlocks(await readWorkbook(filePaths[0]));
  });
  ipcMain.handle(
    "business.appendPricingItems",
    (_, id: string, items: PricingItemInput[]) =>
      appendPricingItems(projects.projectFolder(id), items),
  );
  ipcMain.handle(
    "business.savePricingItem",
    (_, id: string, input: PricingItemInput) =>
      savePricingItem(projects.projectFolder(id), input),
  );
  ipcMain.handle(
    "business.deletePricingItem",
    (_, id: string, itemId: string) =>
      deletePricingItem(projects.projectFolder(id), itemId),
  );
  ipcMain.handle(
    "business.setPricingDeclared",
    (_, id: string, input: PricingDeclaredInput) =>
      setPricingDeclared(projects.projectFolder(id), input),
  );
  ipcMain.handle("business.confirmPricing", (_, id: string) =>
    confirmPricing(projects.projectFolder(id)),
  );
  ipcMain.handle("business.readRuleTables", (_, id: string) =>
    readRuleTables(projects.projectFolder(id)),
  );
  ipcMain.handle("business.buildRuleTables", (_, id: string) =>
    buildRuleTables(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "business.updateRuleTableCell",
    (_, id: string, input: UpdateRuleTableCellInput) =>
      updateRuleTableCell(projects.projectFolder(id), input),
  );
  ipcMain.handle("business.confirmRuleTables", (_, id: string) =>
    confirmRuleTables(projects.projectFolder(id)),
  );
  ipcMain.handle("business.reviewRuleTable", (_, id: string, tableId: string) =>
    reviewRuleTable(projects.projectFolder(id), tableId),
  );
  ipcMain.handle("business.readRuleTableDraftMaterial", (_, id: string) =>
    readRuleTableDraftMaterial(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "business.runRuleTableDraft",
    (_, id: string, request: RunRuleTableDraftRequest) =>
      ruleTableDraft.run(projects.projectFolder(id), request),
  );
  ipcMain.handle("business.buildFilledDraft", async (_, id: string) => {
    const folder = projects.projectFolder(id);
    const draft = await buildBusinessFilledDraft(folder);
    return {
      ...draft,
      path: relative(folder, await businessDeliveryPath(folder)),
    };
  });
  ipcMain.handle("business.openFilledDraft", async (_, id: string) => {
    const path = await businessDeliveryPath(projects.projectFolder(id));
    return (await shell.openPath(path)) === "";
  });
  ipcMain.handle(
    "template.updateField",
    (_, id: string, fieldId: string, patch: TemplateFieldPatch) =>
      updateTemplateField(projects.projectFolder(id), fieldId, patch),
  );
  ipcMain.handle(
    "template.mergeFields",
    (_, id: string, fieldIds: string[], name: string) =>
      mergeTemplateFields(projects.projectFolder(id), fieldIds, name),
  );
  ipcMain.handle(
    "template.splitField",
    (_, id: string, fieldId: string, parts: string[]) =>
      splitTemplateField(projects.projectFolder(id), fieldId, parts),
  );
  ipcMain.handle(
    "template.setFieldNa",
    (_, id: string, fieldId: string | string[], reason: string | null) =>
      setTemplateFieldNa(projects.projectFolder(id), fieldId, reason),
  );
  ipcMain.handle("template.confirm", (_, id: string) =>
    confirmTemplate(projects.projectFolder(id)),
  );
  ipcMain.handle("template.reopen", (_, id: string) =>
    reopenTemplate(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "template.previewChapter",
    (_, id: string, chapterId: string) =>
      previewTemplateChapter(projects.projectFolder(id), chapterId),
  );
  ipcMain.handle("template.readClassify", (_, id: string) =>
    templateClassify.read(projects.projectFolder(id)),
  );
  ipcMain.handle("template.readClassifyMaterial", (_, id: string) =>
    templateClassify.material(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "template.runClassify",
    (_, id: string, request: RunTemplateClassifyRequest) =>
      templateClassify.run(projects.projectFolder(id), request),
  );
  ipcMain.handle("template.cancelClassify", (_, id: string, runId: string) =>
    templateClassify.cancel(projects.projectFolder(id), runId),
  );
  ipcMain.handle("template.get", (_, id: string) =>
    readTemplateSummary(projects.projectFolder(id)),
  );
  ipcMain.handle("template.importDraft", async (event, id: string) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner) return { status: "cancelled" };
    const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
      title: "选择商务底稿",
      properties: ["openFile"],
      filters: [{ name: "Word 文档", extensions: ["docx"] }],
    });
    if (canceled || !filePaths.length) return { status: "cancelled" };
    try {
      const template = await importTemplateDraft(
        projects.projectFolder(id),
        filePaths[0],
      );
      return { status: "imported", template };
    } catch (error) {
      // 选择文件本身失败（损坏、加密、无文字层）要让界面看到原因，而不是静默取消。
      return { status: "invalid", message: (error as Error).message };
    }
  });
  ipcMain.handle(
    "template.extractFromTender",
    async (
      _,
      id: string,
      options?: import("@chengtou/contracts").TemplateExtractOptions,
    ) => {
      const folder = projects.projectFolder(id);
      if (!options?.locateRevision)
        return extractTemplateFromTender(folder, options);
      const selected = textModelSettings.select(options.locateRevision);
      if (selected.status !== "ready")
        return { status: "invalid", message: "请先配置文本模型。" };
      return extractTemplateFromTender(folder, options, (blocks) =>
        locateFormatHeading(blocks, selected.model, liveText("定位投标格式")),
      );
    },
  );
  ipcMain.handle("project.pingOpenXml", async (_, id: string) => {
    const helper = openXmlService();
    if (!helper || helper.folder !== projects.projectFolder(id))
      throw new Error("请先打开当前项目。");
    return helper.ping();
  });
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
    (_, id: string, mode: WorkMode) => {
      const impact = projects.previewModeSwitch(id, mode);
      return { ...impact, activeTasks: countActiveTasks(id) };
    },
  );
  ipcMain.handle("project.switchMode", (_, id: string, mode: WorkMode) => {
    const active = countActiveTasks(id);
    if (active)
      throw new Error(
        `还有 ${active} 个任务未结束，请先在任务中心暂停或等待完成后再切换模式。`,
      );
    return projects.switchMode(id, mode);
  });
  /**
   * 切换模式前必须没有未结束的任务（FR-PRJ 模式切换规则）。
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
  ipcMain.handle("scope.previewRange", (_, id: string) =>
    previewRange(projects.projectFolder(id)),
  );
  ipcMain.handle("project.confirmImport", (_, id: string, token: string) =>
    confirmRange(projects.projectFolder(id), token),
  );
  ipcMain.handle(
    "project.confirmAnalysis",
    (_, id: string, confirmation: AnalysisConfirmation) =>
      confirmAnalysis(projects.projectFolder(id), confirmation),
  );
  ipcMain.handle(
    "analysis.editFields",
    (_, id: string, key: EditableFieldKey, edit: AnalysisFieldEdit) =>
      editAnalysisFields(projects.projectFolder(id), key, edit),
  );
  ipcMain.handle(
    "analysis.editProjectInfo",
    (_, id: string, edit: ProjectInfoEdit) =>
      editProjectInfo(projects.projectFolder(id), edit),
  );
  ipcMain.handle(
    "analysis.saveManualConclusion",
    (_, id: string, request: ManualConclusionRequest) =>
      saveManualConclusion(projects.projectFolder(id), request),
  );
  ipcMain.handle("analysis.projectOverview", (_, id: string) =>
    projectOverview(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "analysis.runProjectOverview",
    (_, id: string, version: AnalysisRunVersion) =>
      runProjectOverview(projects.projectFolder(id), version),
  );
  ipcMain.handle("analysis.responseRequirements", (_, id: string) =>
    responseRequirements(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "analysis.runResponseRequirements",
    (_, id: string, version: AnalysisRunVersion) =>
      runResponseRequirements(projects.projectFolder(id), version),
  );
  ipcMain.handle("analysis.purchaser", (_, id: string) =>
    purchaser(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "analysis.runPurchaser",
    (_, id: string, version: AnalysisRunVersion) =>
      runPurchaser(projects.projectFolder(id), version),
  );
  ipcMain.handle("analysis.delivery", (_, id: string) =>
    delivery(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "analysis.runDelivery",
    (_, id: string, version: AnalysisRunVersion) =>
      runDelivery(projects.projectFolder(id), version),
  );
  ipcMain.handle("analysis.technicalScores", (_, id: string) =>
    technicalScores(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "analysis.runTechnicalScores",
    (_, id: string, version: AnalysisRunVersion) =>
      runTechnicalScores(projects.projectFolder(id), version),
  );
  ipcMain.handle("analysis.projectInfo", (_, id: string) =>
    projectInfo(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "analysis.runProjectInfo",
    (_, id: string, version: AnalysisRunVersion) =>
      runProjectInfo(projects.projectFolder(id), version),
  );
  ipcMain.handle("scope.list", (_, id: string) =>
    projectScopes(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "scope.confirm",
    (_, id: string, revision: string, scopeId: string) =>
      confirmScope(projects.projectFolder(id), revision, scopeId),
  );
  ipcMain.handle("source.list", (_, id: string) => projects.sources(id));
  ipcMain.handle(
    "source.setRole",
    (_, id: string, sourceId: string, role: SourceRole) =>
      setSourceRole(projects.projectFolder(id), sourceId, role),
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
      removeSource(projects.projectFolder(id), sourceId, true);
      return true;
    },
  );
  ipcMain.handle("source.listAddenda", (_, id: string) =>
    listAddendumConflicts(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "source.decideAddendum",
    (_, id: string, key: string, decision: AddendumDecisionKind) =>
      decideAddendumConflict(projects.projectFolder(id), key, decision),
  );
  const tenderAgent = new TenderAgent(textModelSettings);
  ipcMain.handle("analysis.tenderState", (_, id: string, scope: number) =>
    tenderAgent.state(projects.projectFolder(id), scope),
  );
  ipcMain.handle(
    "analysis.runTenderAgent",
    (_, id: string, scope: number, revision: string) =>
      tenderAgent.run(projects.projectFolder(id), scope, revision),
  );
  ipcMain.handle("analysis.cancelTenderAgent", (_, id: string, scope: number) =>
    tenderAgent.cancel(projects.projectFolder(id), scope),
  );
  ipcMain.handle(
    "analysis.reviewTenderFinding",
    (_, id: string, request: import("@chengtou/contracts").ReviewFinding) =>
      tenderAgent.review(projects.projectFolder(id), request),
  );
  const conflictModelRunner = new ConflictModelRunner(
    textModelSettings,
    liveText("文件冲突分析"),
  );
  ipcMain.handle("source.readConflictModel", (_, id: string) =>
    conflictModelRunner.read(projects.projectFolder(id)),
  );
  ipcMain.handle("source.readConflictModelMaterial", (_, id: string) =>
    conflictModelRunner.material(projects.projectFolder(id)),
  );
  ipcMain.handle(
    "source.detectConflicts",
    (_, id: string, request: RunSourceConflictModelRequest) =>
      conflictModelRunner.run(projects.projectFolder(id), request),
  );
  ipcMain.handle(
    "source.cancelConflictDetection",
    (_, id: string, runId: string) =>
      conflictModelRunner.cancel(projects.projectFolder(id), runId),
  );
  ipcMain.handle("source.listConflictTasks", (_, id?: string) => {
    if (id !== undefined)
      return conflictModelRunner.list(projects.projectFolder(id), id);
    return projects
      .listProjectIds()
      .flatMap((id) => {
        try {
          return conflictModelRunner.list(projects.projectFolder(id), id);
        } catch {
          console.warn("无法读取项目的补遗冲突识别任务", id);
          return [];
        }
      })
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  });
  ipcMain.handle("source.convertSource", (_, id: string, sourceId: string) =>
    runSourceWorker({
      action: "convert",
      folder: projects.projectFolder(id),
      sourceId,
    }),
  );
  ipcMain.handle(
    "source.importSource",
    async (event, id: string, dropped?: string[]) => {
      const folder = projects.projectFolder(id);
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
          const result = await runSourceWorker({ folder, file });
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
