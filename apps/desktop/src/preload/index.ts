import { contextBridge, ipcRenderer, webUtils } from "electron";
import type {
  LibraryBridge,
  ProjectBridge,
  SettingsBridge,
} from "@chengtou/contracts";

const projects: ProjectBridge = {
  watchModelActivity: (listener) => {
    const receive = (
      _: Electron.IpcRendererEvent,
      tasks: Parameters<typeof listener>[0],
    ) => listener(tasks);
    ipcRenderer.on("model.activity", receive);
    return () => {
      ipcRenderer.removeListener("model.activity", receive);
    };
  },
  listModelTasks: (id) => ipcRenderer.invoke("writing.listModelTasks", id),
  listBatchTasks: (id) => ipcRenderer.invoke("writing.listBatchTasks", id),
  dismissFinishedTasks: () =>
    ipcRenderer.invoke("writing.dismissFinishedTasks"),
  exportTaskLogs: (contents) =>
    ipcRenderer.invoke("writing.exportTaskLogs", contents),
  previewRange: (id) => ipcRenderer.invoke("scope.previewRange", id),
  confirmRange: (id, token) =>
    ipcRenderer.invoke("project.confirmImport", id, token),
  readOutlineScoreMappings: (id) =>
    ipcRenderer.invoke("outline.readScoreMappings", id),
  readOutlineReview: (id) => ipcRenderer.invoke("outline.readReview", id),
  suggestChapter: (id, rootId, confirmationId, snapshotId, revision) =>
    ipcRenderer.invoke(
      "outline.suggestChapter",
      id,
      rootId,
      confirmationId,
      snapshotId,
      revision,
    ),
  suggestInitialOutline: (id, revision, settingsRevision, adjustment) =>
    ipcRenderer.invoke(
      "outline.suggestInitial",
      id,
      revision,
      settingsRevision,
      adjustment,
    ),
  readOutlineReviewAi: (id) => ipcRenderer.invoke("outline.readReviewAi", id),
  runOutlineReviewAi: (id, request) =>
    ipcRenderer.invoke("outline.runReviewAi", id, request),
  cancelOutlineReviewAi: (id, runId) =>
    ipcRenderer.invoke("outline.cancelReviewAi", id, runId),
  listOutlineReviewAiTasks: (id) =>
    ipcRenderer.invoke("outline.listReviewAiTasks", id),
  saveOutlineReviewDisposition: (id, request) =>
    ipcRenderer.invoke("outline.saveReviewDisposition", id, request),
  saveOutlineScoreMapping: (id, request) =>
    ipcRenderer.invoke("outline.saveScoreMapping", id, request),
  listAssets: (id, filter) => ipcRenderer.invoke("asset.list", id, filter),
  generateAsset: (id, assetId) =>
    ipcRenderer.invoke("asset.generate", id, assetId),
  regenerateAsset: (id, assetId, request) =>
    ipcRenderer.invoke("asset.regenerate", id, assetId, request),
  cancelAssetImage: (id, runId) =>
    ipcRenderer.invoke("asset.cancelImageGeneration", id, runId),
  listAssetImageTasks: (id) => ipcRenderer.invoke("asset.listImageTasks", id),
  replaceAsset: (id, assetId) =>
    ipcRenderer.invoke("asset.replace", id, assetId),
  deleteAsset: (id, assetId) => ipcRenderer.invoke("asset.delete", id, assetId),
  openAsset: (id, assetId) => ipcRenderer.invoke("asset.open", id, assetId),
  finalPlan: (id) => ipcRenderer.invoke("export.finalPlan", id),
  trialReview: (id, key, scoreId, revision, previousGap) =>
    ipcRenderer.invoke(
      "export.trialReview",
      id,
      key,
      scoreId,
      revision,
      previousGap,
    ),
  applyFinalChanges: (id, key, changes) =>
    ipcRenderer.invoke("export.applyFinalChanges", id, key, changes),
  readDraftExportPage: (id, styleId) =>
    ipcRenderer.invoke("export.readDraft", id, styleId),
  publishDraftExport: (id, reviewKey, styleId, mode) =>
    ipcRenderer.invoke("export.publishDraft", id, reviewKey, styleId, mode),
  revealDraftExport: (id, snapshotId, mode) =>
    ipcRenderer.invoke("export.revealDraft", id, snapshotId, mode),
  checkWordQuality: (id, snapshotId, mode) =>
    ipcRenderer.invoke("export.wordQuality", id, snapshotId, mode),
  openDraftExport: (id, snapshotId, mode) =>
    ipcRenderer.invoke("export.openDraft", id, snapshotId, mode),
  readSectionContext: (id, chapterId) =>
    ipcRenderer.invoke("writing.readSectionContext", id, chapterId),
  readSectionLayout: (id, chapterId) =>
    ipcRenderer.invoke("writing.readSectionLayout", id, chapterId),
  previewSectionWord: (id, chapterId, styleId) =>
    ipcRenderer.invoke("writing.previewSectionWord", id, chapterId, styleId),
  assistSection: (id, chapterId, request) =>
    ipcRenderer.invoke("writing.assistSection", id, chapterId, request),
  readSectionModelMaterial: (id, chapterId) =>
    ipcRenderer.invoke("writing.readSectionModelMaterial", id, chapterId),
  readSectionModelRun: (id, chapterId) =>
    ipcRenderer.invoke("writing.readSectionModelRun", id, chapterId),
  generateSectionModel: (id, chapterId, request) =>
    ipcRenderer.invoke("writing.generateSectionModel", id, chapterId, request),
  adoptSectionModel: (id, chapterId, request) =>
    ipcRenderer.invoke("writing.adoptSectionModel", id, chapterId, request),
  cancelSectionModel: (id, chapterId, runId) =>
    ipcRenderer.invoke("writing.cancelSectionModel", id, chapterId, runId),
  readLengthAdjust: (id, chapterId) =>
    ipcRenderer.invoke("writing.readLengthAdjust", id, chapterId),
  readLengthMaterial: (id, chapterId, direction) =>
    ipcRenderer.invoke("writing.readLengthMaterial", id, chapterId, direction),
  adjustLength: (id, chapterId, request) =>
    ipcRenderer.invoke("writing.adjustLength", id, chapterId, request),
  adoptLengthAdjust: (id, chapterId, request) =>
    ipcRenderer.invoke("writing.adoptLengthAdjust", id, chapterId, request),
  cancelLengthAdjust: (id, chapterId, runId) =>
    ipcRenderer.invoke("writing.cancelLengthAdjust", id, chapterId, runId),
  listLengthTasks: (id) => ipcRenderer.invoke("writing.listLengthTasks", id),
  readSectionBatchPreview: (id) =>
    ipcRenderer.invoke("writing.readSectionBatchPreview", id),
  readSectionBatch: (id, batchId) =>
    ipcRenderer.invoke("writing.readSectionBatch", id, batchId),
  startSectionBatch: (id, request) =>
    ipcRenderer.invoke("writing.startSectionBatch", id, request),
  pauseSectionBatch: (id, batchId) =>
    ipcRenderer.invoke("writing.pauseSectionBatch", id, batchId),
  resumeSectionBatch: (id, batchId) =>
    ipcRenderer.invoke("writing.resumeSectionBatch", id, batchId),
  cancelSectionBatch: (id, batchId) =>
    ipcRenderer.invoke("writing.cancelSectionBatch", id, batchId),
  retrySectionBatchItem: (id, batchId, chapterId) =>
    ipcRenderer.invoke("writing.retrySectionBatchItem", id, batchId, chapterId),
  readOfflineRehearsal: (id, chapterId) =>
    ipcRenderer.invoke("writing.readOfflineRehearsal", id, chapterId),
  runOfflineRehearsal: (id, chapterId, request) =>
    ipcRenderer.invoke("writing.runOfflineRehearsal", id, chapterId, request),
  readSectionPlan: (id, chapterId) =>
    ipcRenderer.invoke("writing.readSectionPlan", id, chapterId),
  readWritingWordCount: (id) => ipcRenderer.invoke("writing.readWordCount", id),
  readWritingConsistency: (id) =>
    ipcRenderer.invoke("writing.readConsistency", id),
  readConsistencyModel: (id) =>
    ipcRenderer.invoke("writing.readConsistencyModel", id),
  runConsistencyModel: (id, request) =>
    ipcRenderer.invoke("writing.runConsistencyModel", id, request),
  cancelConsistencyModel: (id, runId) =>
    ipcRenderer.invoke("writing.cancelConsistencyModel", id, runId),
  listConsistencyModelTasks: (id) =>
    ipcRenderer.invoke("writing.listConsistencyModelTasks", id),
  saveSectionPlan: (id, chapterId, request) =>
    ipcRenderer.invoke("writing.saveSectionPlan", id, chapterId, request),
  readSectionDraft: (id, chapterId) =>
    ipcRenderer.invoke("writing.readSectionDraft", id, chapterId),
  generateSectionCandidate: (id, chapterId, basisKey) =>
    ipcRenderer.invoke(
      "writing.generateSectionCandidate",
      id,
      chapterId,
      basisKey,
    ),
  adoptSectionCandidate: (id, chapterId, candidateId, expectedBodyId) =>
    ipcRenderer.invoke(
      "writing.adoptSectionCandidate",
      id,
      chapterId,
      candidateId,
      expectedBodyId,
    ),
  saveSectionBodyEdit: (id, chapterId, request) =>
    ipcRenderer.invoke("writing.saveSectionBodyEdit", id, chapterId, request),
  readServicePeriod: (id) => ipcRenderer.invoke("facts.readServicePeriod", id),
  confirmServicePeriod: (id, reviewKey) =>
    ipcRenderer.invoke("facts.confirmServicePeriod", id, reviewKey),
  readFactSheet: (id) => ipcRenderer.invoke("facts.get", id),
  readFactReferences: (id) => ipcRenderer.invoke("facts.readReferences", id),
  saveFactSheet: (id, request) => ipcRenderer.invoke("facts.save", id, request),
  confirmFactSheet: (id, request) =>
    ipcRenderer.invoke("facts.confirm", id, request),
  verifyFactItems: (id, request) =>
    ipcRenderer.invoke("facts.verify", id, request),
  readPersonSelection: (id) =>
    ipcRenderer.invoke("facts.readPersonSelection", id),
  listPersonCandidates: (id, requirementId) =>
    ipcRenderer.invoke("facts.listPersonCandidates", id, requirementId),
  savePersonRequirement: (id, request) =>
    ipcRenderer.invoke("facts.savePersonRequirement", id, request),
  deletePersonRequirement: (id, request) =>
    ipcRenderer.invoke("facts.deletePersonRequirement", id, request),
  selectPerson: (id, request) =>
    ipcRenderer.invoke("facts.selectPerson", id, request),
  clearPersonSelection: (id, request) =>
    ipcRenderer.invoke("facts.clearPersonSelection", id, request),
  readFactDraft: (id) => ipcRenderer.invoke("facts.readDraft", id),
  runFactDraft: (id, request) =>
    ipcRenderer.invoke("facts.runDraft", id, request),
  cancelFactDraft: (id, runId) =>
    ipcRenderer.invoke("facts.cancelDraft", id, runId),
  listFactDraftTasks: (id) => ipcRenderer.invoke("facts.listDraftTasks", id),
  adoptFactDraft: (id, request) =>
    ipcRenderer.invoke("facts.adoptDraft", id, request),
  readSuboutline: (id, rootId) =>
    ipcRenderer.invoke("outline.readSuboutline", id, rootId),
  confirmSuboutline: (id, rootId, request) =>
    ipcRenderer.invoke("outline.confirmSuboutline", id, rootId, request),
  readWritingOutline: (id) =>
    ipcRenderer.invoke("outline.readWritingOutline", id),
  readOutlineSelection: (id) => ipcRenderer.invoke("outline.readSelection", id),
  confirmOutlineSelection: (id, reviewKey, workspaceKey) =>
    ipcRenderer.invoke("outline.confirmSelection", id, reviewKey, workspaceKey),
  readOutlineDraft: (id) => ipcRenderer.invoke("outline.readDraft", id),
  saveOutlineDraft: (id, request) =>
    ipcRenderer.invoke("outline.saveDraft", id, request),
  flushOutlineDraft: (id, request) =>
    ipcRenderer.sendSync("outline.flushDraft", id, request),
  discardUnsavedOutlineOnClose: () =>
    ipcRenderer.sendSync("outline.discardOnClose"),
  outlineCandidates: (id, scopeVersion, confirmedAt) =>
    ipcRenderer.invoke("outline.candidates", id, scopeVersion, confirmedAt),
  editAnalysisFields: (id, key, edit) =>
    ipcRenderer.invoke("analysis.editFields", id, key, edit),
  editProjectInfo: (id, edit) =>
    ipcRenderer.invoke("analysis.editProjectInfo", id, edit),
  saveManualConclusion: (id, request) =>
    ipcRenderer.invoke("analysis.saveManualConclusion", id, request),
  confirmAnalysis: (id, confirmation) =>
    ipcRenderer.invoke("project.confirmAnalysis", id, confirmation),
  projectOverview: (id) => ipcRenderer.invoke("analysis.projectOverview", id),
  runProjectOverview: (id, version) =>
    ipcRenderer.invoke("analysis.runProjectOverview", id, version),
  responseRequirements: (id) =>
    ipcRenderer.invoke("analysis.responseRequirements", id),
  runResponseRequirements: (id, version) =>
    ipcRenderer.invoke("analysis.runResponseRequirements", id, version),
  purchaser: (id) => ipcRenderer.invoke("analysis.purchaser", id),
  runPurchaser: (id, version) =>
    ipcRenderer.invoke("analysis.runPurchaser", id, version),
  delivery: (id) => ipcRenderer.invoke("analysis.delivery", id),
  runDelivery: (id, version) =>
    ipcRenderer.invoke("analysis.runDelivery", id, version),
  technicalScores: (id) => ipcRenderer.invoke("analysis.technicalScores", id),
  runTechnicalScores: (id, version) =>
    ipcRenderer.invoke("analysis.runTechnicalScores", id, version),
  projectInfo: (id) => ipcRenderer.invoke("analysis.projectInfo", id),
  tenderState: (id, scope) =>
    ipcRenderer.invoke("analysis.tenderState", id, scope),
  runTenderAgent: (id, scope, revision) =>
    ipcRenderer.invoke("analysis.runTenderAgent", id, scope, revision),
  cancelTenderAgent: (id, scope) =>
    ipcRenderer.invoke("analysis.cancelTenderAgent", id, scope),
  reviewTenderFinding: (id, request) =>
    ipcRenderer.invoke("analysis.reviewTenderFinding", id, request),
  runProjectInfo: (id, version) =>
    ipcRenderer.invoke("analysis.runProjectInfo", id, version),
  scopes: (id) => ipcRenderer.invoke("scope.list", id),
  confirmScope: (id, revision, scopeId) =>
    ipcRenderer.invoke("scope.confirm", id, revision, scopeId),
  pingOpenXml: (id) => ipcRenderer.invoke("project.pingOpenXml", id),
  sources: (id) => ipcRenderer.invoke("source.list", id),
  removeSource: (id, sourceId) =>
    ipcRenderer.invoke("source.remove", id, sourceId),
  setSourceRole: (id, sourceId, role) =>
    ipcRenderer.invoke("source.setRole", id, sourceId, role),
  listAddenda: (id) => ipcRenderer.invoke("source.listAddenda", id),
  decideAddendum: (id, key, decision) =>
    ipcRenderer.invoke("source.decideAddendum", id, key, decision),
  readConflictModel: (id) => ipcRenderer.invoke("source.readConflictModel", id),
  readConflictModelMaterial: (id) =>
    ipcRenderer.invoke("source.readConflictModelMaterial", id),
  detectConflicts: (id, request) =>
    ipcRenderer.invoke("source.detectConflicts", id, request),
  cancelConflictDetection: (id, runId) =>
    ipcRenderer.invoke("source.cancelConflictDetection", id, runId),
  listConflictTasks: (id) => ipcRenderer.invoke("source.listConflictTasks", id),
  convertSource: (id, sourceId) =>
    ipcRenderer.invoke("source.convertSource", id, sourceId),
  importSource: (id, files) =>
    ipcRenderer.invoke(
      "source.importSource",
      id,
      files?.map((file) => webUtils.getPathForFile(file as File)),
    ),
  list: () => ipcRenderer.invoke("project.list"),
  open: (id) => ipcRenderer.invoke("project.open", id),
  create: (name, location, mode) =>
    ipcRenderer.invoke("project.create", name, location, mode),
  previewModeSwitch: (id, mode) =>
    ipcRenderer.invoke("project.previewModeSwitch", id, mode),
  switchMode: (id, mode) => ipcRenderer.invoke("project.switchMode", id, mode),
  readBusinessFill: (id) => ipcRenderer.invoke("business.readFill", id),
  readBusinessFillMaterial: (id) =>
    ipcRenderer.invoke("business.readFillMaterial", id),
  resolveBusinessAuthorities: (id) =>
    ipcRenderer.invoke("business.resolveAuthorities", id),
  runBusinessFill: (id, request) =>
    ipcRenderer.invoke("business.runFill", id, request),
  cancelBusinessFill: (id, runId) =>
    ipcRenderer.invoke("business.cancelFill", id, runId),
  setBusinessFieldValue: (id, fieldId, value) =>
    ipcRenderer.invoke("business.setFieldValue", id, fieldId, value),
  setBusinessFieldNa: (id, fieldId, reason) =>
    ipcRenderer.invoke("business.setFieldNa", id, fieldId, reason),
  reviewBusinessField: (id, fieldId) =>
    ipcRenderer.invoke("business.reviewField", id, fieldId),
  buildBusinessFilledDraft: (id) =>
    ipcRenderer.invoke("business.buildFilledDraft", id),
  openBusinessFilledDraft: (id) =>
    ipcRenderer.invoke("business.openFilledDraft", id),
  readPricing: (id) => ipcRenderer.invoke("business.readPricing", id),
  pickPricingWorkbook: () => ipcRenderer.invoke("business.pickPricingWorkbook"),
  appendPricingItems: (id, items) =>
    ipcRenderer.invoke("business.appendPricingItems", id, items),
  savePricingItem: (id, input) =>
    ipcRenderer.invoke("business.savePricingItem", id, input),
  deletePricingItem: (id, itemId) =>
    ipcRenderer.invoke("business.deletePricingItem", id, itemId),
  setPricingDeclared: (id, input) =>
    ipcRenderer.invoke("business.setPricingDeclared", id, input),
  confirmPricing: (id) => ipcRenderer.invoke("business.confirmPricing", id),
  readRuleTables: (id) => ipcRenderer.invoke("business.readRuleTables", id),
  buildRuleTables: (id) => ipcRenderer.invoke("business.buildRuleTables", id),
  updateRuleTableCell: (id, input) =>
    ipcRenderer.invoke("business.updateRuleTableCell", id, input),
  confirmRuleTables: (id) =>
    ipcRenderer.invoke("business.confirmRuleTables", id),
  reviewRuleTable: (id, tableId) =>
    ipcRenderer.invoke("business.reviewRuleTable", id, tableId),
  readRuleTableDraftMaterial: (id) =>
    ipcRenderer.invoke("business.readRuleTableDraftMaterial", id),
  runRuleTableDraft: (id, request) =>
    ipcRenderer.invoke("business.runRuleTableDraft", id, request),
  readTemplate: (id) => ipcRenderer.invoke("template.get", id),
  importTemplateDraft: (id) => ipcRenderer.invoke("template.importDraft", id),
  extractTemplateFromTender: (id, options) =>
    ipcRenderer.invoke("template.extractFromTender", id, options),
  scanTemplateFields: (id) => ipcRenderer.invoke("template.scanFields", id),
  readTemplateClassify: (id) => ipcRenderer.invoke("template.readClassify", id),
  readTemplateClassifyMaterial: (id) =>
    ipcRenderer.invoke("template.readClassifyMaterial", id),
  runTemplateClassify: (id, request) =>
    ipcRenderer.invoke("template.runClassify", id, request),
  cancelTemplateClassify: (id, runId) =>
    ipcRenderer.invoke("template.cancelClassify", id, runId),
  updateTemplateField: (id, fieldId, patch) =>
    ipcRenderer.invoke("template.updateField", id, fieldId, patch),
  mergeTemplateFields: (id, fieldIds, name) =>
    ipcRenderer.invoke("template.mergeFields", id, fieldIds, name),
  splitTemplateField: (id, fieldId, parts) =>
    ipcRenderer.invoke("template.splitField", id, fieldId, parts),
  setTemplateFieldNa: (id, fieldId, reason) =>
    ipcRenderer.invoke("template.setFieldNa", id, fieldId, reason),
  confirmTemplate: (id) => ipcRenderer.invoke("template.confirm", id),
  reopenTemplate: (id) => ipcRenderer.invoke("template.reopen", id),
  previewTemplateChapter: (id, chapterId) =>
    ipcRenderer.invoke("template.previewChapter", id, chapterId),
  chooseProjectLocation: () => ipcRenderer.invoke("project.chooseLocation"),
  openProjectFolder: () => ipcRenderer.invoke("project.openFolder"),
  openProjectFolderAsCopy: (folder) =>
    ipcRenderer.invoke("project.openFolderAsCopy", folder),
  copy: (id, location) => ipcRenderer.invoke("project.copy", id, location),
  rename: (id, name) => ipcRenderer.invoke("project.rename", id, name),
  archive: (id, archived) =>
    ipcRenderer.invoke("project.archive", id, archived),
  remove: (id, confirm) => ipcRenderer.invoke("project.delete", id, confirm),
};
contextBridge.exposeInMainWorld("projects", projects);

const settings: SettingsBridge = {
  readTextModel: () => ipcRenderer.invoke("settings.readTextModel"),
  saveTextModel: (request) =>
    ipcRenderer.invoke("settings.saveTextModel", request),
  testTextModel: (revision) =>
    ipcRenderer.invoke("settings.testTextModel", revision),
  readImageModel: () => ipcRenderer.invoke("settings.readImageModel"),
  saveImageModel: (request) =>
    ipcRenderer.invoke("settings.saveImageModel", request),
  testImageModel: (revision) =>
    ipcRenderer.invoke("settings.testImageModel", revision),
};
contextBridge.exposeInMainWorld("settings", settings);

const library: LibraryBridge = {
  getProfile: () => ipcRenderer.invoke("library.getProfile"),
  saveProfile: (request) => ipcRenderer.invoke("library.saveProfile", request),
  listCertificates: () => ipcRenderer.invoke("library.listCertificates"),
  saveCertificate: (request) =>
    ipcRenderer.invoke("library.saveCertificate", request),
  deleteCertificate: (certificateId) =>
    ipcRenderer.invoke("library.deleteCertificate", certificateId),
  listEmployees: () => ipcRenderer.invoke("library.listEmployees"),
  saveEmployee: (request) =>
    ipcRenderer.invoke("library.saveEmployee", request),
  deleteEmployee: (employeeId) =>
    ipcRenderer.invoke("library.deleteEmployee", employeeId),
  listPerformances: () => ipcRenderer.invoke("library.listPerformances"),
  savePerformance: (request) =>
    ipcRenderer.invoke("library.savePerformance", request),
  deletePerformance: (performanceId) =>
    ipcRenderer.invoke("library.deletePerformance", performanceId),
  listAssets: () => ipcRenderer.invoke("library.listAssets"),
  addAssets: (request) => ipcRenderer.invoke("library.addAsset", request),
  deleteAsset: (assetId) => ipcRenderer.invoke("library.deleteAsset", assetId),
  openAsset: (assetId) => ipcRenderer.invoke("library.openAsset", assetId),
  listKnowledge: () => ipcRenderer.invoke("library.listKnowledge"),
  searchKnowledge: (request) =>
    ipcRenderer.invoke("library.searchKnowledge", request),
  getKnowledge: (documentId) =>
    ipcRenderer.invoke("library.getKnowledge", documentId),
  importKnowledge: (request) =>
    ipcRenderer.invoke("library.importKnowledge", request),
  knowledgeUsage: (documentId) =>
    ipcRenderer.invoke("library.knowledgeUsage", documentId),
  deleteKnowledge: (documentId) =>
    ipcRenderer.invoke("library.deleteKnowledge", documentId),
  openKnowledge: (documentId) =>
    ipcRenderer.invoke("library.openKnowledge", documentId),
  listProjectKnowledge: (projectId) =>
    ipcRenderer.invoke("library.listProjectKnowledge", projectId),
  addProjectKnowledge: (projectId, documentId) =>
    ipcRenderer.invoke("library.addProjectKnowledge", projectId, documentId),
  removeProjectKnowledge: (projectId, documentId) =>
    ipcRenderer.invoke("library.removeProjectKnowledge", projectId, documentId),
  listStyles: () => ipcRenderer.invoke("library.listStyles"),
  importStyle: () => ipcRenderer.invoke("library.importStyle"),
  saveStyle: (request) => ipcRenderer.invoke("library.saveStyle", request),
  copyStyle: (styleId) => ipcRenderer.invoke("library.copyStyle", styleId),
  deleteStyle: (styleId) => ipcRenderer.invoke("library.deleteStyle", styleId),
  previewStyle: (styleId) =>
    ipcRenderer.invoke("library.previewStyle", styleId),
};
contextBridge.exposeInMainWorld("library", library);
