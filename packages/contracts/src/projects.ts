import type { WordQuality } from "./final-assist";
import type { FinalChange, FinalPlan, TrialFinding } from "./final-assist";
import type {
  SectionAssistRequest,
  SectionAssistResult,
} from "./section-assist";
import type {
  ConfirmSuboutlineRequest,
  ConfirmSuboutlineResult,
  SuboutlineState,
  WritingOutlineNode,
} from "./suboutline";
import type {
  GenerateSectionModelRequest,
  GenerateSectionModelResult,
  SectionModelRunState,
  SectionModelTask,
} from "./section-model-run";
import type {
  SectionBatchActionResult,
  SectionBatchCandidate,
  SectionBatchState,
  SectionBatchTask,
  StartSectionBatchRequest,
  StartSectionBatchResult,
} from "./section-batch";
import type {
  DismissFinishedTasksResult,
  ExportTaskLogsResult,
} from "./task-records";
import type { SourceRole } from "./source-role";
import type {
  AddendumConflict,
  AddendumDecisionKind,
  AddendumDecisionRecord,
} from "./addendum";
import type {
  RunSourceConflictModelRequest,
  RunSourceConflictModelResult,
  SourceConflictModelMaterialReview,
  SourceConflictModelState,
  SourceConflictModelTask,
} from "./source-conflict-model";
import type {
  SaveSectionPlanRequest,
  SavedSectionPlan,
  SectionWritingPlanState,
} from "./section-plan";
import type {
  OfflineRehearsalRequest,
  OfflineRehearsalResult,
  OfflineRehearsalState,
} from "./section-offline-rehearsal";
import type { SectionLayoutReport } from "./section-layout";
import type { SectionWordPreviewResult } from "./section-word-preview";
import type { SectionModelMaterialReview } from "./section-model-material";
import type {
  AdjustSectionLengthRequest,
  AdjustSectionLengthResult,
  SectionLengthAdjustState,
  SectionLengthDirection,
  SectionLengthMaterialReview,
  SectionLengthTask,
} from "./section-length-adjust";
import type { SectionWritingContext } from "./section-context";
import type { WritingWordCountState } from "./section-word-count";
import type { WritingConsistencyState } from "./writing-consistency";
import type {
  ConsistencyModelState,
  ConsistencyModelTask,
  RunConsistencyModelRequest,
  RunConsistencyModelResult,
} from "./writing-consistency-model";
import type {
  DraftExportMode,
  DraftExportPageState,
  OpenDraftExportResult,
} from "./draft-export";
import type {
  AssetListFilter,
  DeleteAssetResult,
  GenerateAssetResult,
  ProjectAsset,
  ReplaceAssetResult,
} from "./asset";
import type {
  AssetImageTask,
  RegenerateAssetRequest,
  RegenerateAssetResult,
} from "./asset-image-run";
import type {
  AdoptModelSectionRequest,
  AdoptedSectionDraft,
  SectionBodyEditRequest,
  SectionDraftState,
} from "./section-draft";
import type { ServicePeriodState } from "./project-facts";
import type {
  ConfirmFactSheetRequest,
  ConfirmFactSheetResult,
  FactReferences,
  FactSheet,
  SaveFactSheetRequest,
  SaveFactSheetResult,
  VerifyFactItemsRequest,
  VerifyFactItemsResult,
} from "./facts";
import type {
  ClearPersonSelectionRequest,
  ClearPersonSelectionResult,
  DeletePersonRequirementRequest,
  DeletePersonRequirementResult,
  PersonCandidate,
  PersonSelectionState,
  SavePersonRequirementRequest,
  SavePersonRequirementResult,
  SelectPersonRequest,
  SelectPersonResult,
} from "./person-selection";
import type {
  AdoptFactDraftRequest,
  AdoptFactDraftResult,
  FactDraftState,
  FactDraftTask,
  RunFactDraftRequest,
  RunFactDraftResult,
} from "./fact-draft";
import type {
  OutlineDraft,
  SaveOutlineDraftResult,
  OutlineScoreMappings,
  OutlineSelectionState,
  SaveOutlineDraftRequest,
  SaveOutlineScoreMappingRequest,
} from "./outline";
import type {
  OutlineReviewAiState,
  OutlineReviewAiTask,
  OutlineReviewState,
  RunOutlineReviewAiRequest,
  RunOutlineReviewAiResult,
  SaveOutlineReviewDispositionRequest,
} from "./outline-review";
import type {
  ManualConclusionRequest,
  AnalysisConfirmation,
  AnalysisRunVersion,
} from "./analysis-confirmation";
import type { SourcedTextState } from "./sourced-text";
import type { ResponseRequirementsState } from "./response-requirements";
import type { PurchaserState } from "./purchaser";
import type { DeliveryState } from "./delivery";
import type { TechnicalScoreState } from "./technical-scores";
import type { ProjectInfoState } from "./project-info";
import type {
  BusinessFilledDraftResult,
  BusinessFillMaterialReview,
  BusinessFillState,
  RunBusinessFillRequest,
  RunBusinessFillResult,
} from "./business";
import type {
  PricingDeclaredInput,
  PricingItemInput,
  PricingState,
} from "./pricing";
import type {
  RuleTablesState,
  RuleTableDraftMaterialReview,
  RunRuleTableDraftRequest,
  RunRuleTableDraftResult,
  UpdateRuleTableCellInput,
} from "./rule-table";
import type { StepKey, StepStatus, WorkMode } from "./workflow";
import type {
  ImportTemplateResult,
  TemplateExtractOptions,
  RunTemplateClassifyRequest,
  RunTemplateClassifyResult,
  TemplateChapterPreview,
  TemplateClassifyMaterialReview,
  TemplateClassifyState,
  TemplateFieldPatch,
  TemplateSummary,
} from "./template";

export type StepStates = Partial<Record<StepKey, StepStatus>>;

/**
 * 切换工作模式前的影响说明（FR-统一步骤集合）。只用于确认弹窗，不改任何数据。
 * 状态保留但隐藏的步骤不在 `steps` 里出现，恢复模式后按原状态重新显示。
 */
export interface ModeSwitchImpact {
  current: WorkMode;
  target: WorkMode;
  /** 目标模式新增的步骤，首次启用为「未开始」。 */
  addedSteps: StepKey[];
  /** 目标模式不包含的步骤：状态保留，界面隐藏。 */
  hiddenSteps: StepKey[];
  /** 切换前需要先结束的任务数；大于 0 时切换会被拒绝。 */
  activeTasks: number;
  /** 目标模式是否停用扩写开关（`business` 不写技术正文）。 */
  disablesExpansion: boolean;
}

export type ProjectSummary = {
  id: string;
  name: string;
  tenderNo: string;
  purchaser: string;
  mode: WorkMode;
  steps: StepStates;
  lastStep: StepKey;
  archived: boolean;
  updatedAt: string;
  bidDeadline?: string;
  blockingScoreCount?: number;
};

export interface SourceBlock {
  ordinal: number;
  kind: "heading" | "paragraph" | "table";
  level?: number;
  text: string;
  rows?: string[][];
  /** 原件里的页码，取不到时留空（DOCX 没有分页信息，XLSX 按工作表）。 */
  page?: number;
  pageEnd?: number;
}

/** 可导入的招标文件格式。三种格式都转成同一套块，下游不再区分来源。 */
export const SOURCE_KINDS = ["docx", "pdf", "xlsx"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface ImportedSource {
  generation: number;
  status: "pending" | "converted" | "failed";
  error?: string;
  blocks: SourceBlock[];
  id: string;
  name: string;
  kind: SourceKind;
  role: SourceRole;
  sizeBytes: number;
  importedAt: string;
}

export type ImportResult = "imported" | "duplicate" | "cancelled";

/** 单份文件的导入结果。`rejected` 表示在登记之前就被挡下（格式、大小、占用）。 */
export type SourceImportState = "imported" | "duplicate" | "rejected";

export interface SourceImportItem {
  name: string;
  result: SourceImportState;
  /** 仅仅 `rejected` 时有值：界面上没有文件行可挂提示。 */
  message?: string;
}

/**
 * 一次选择的导入结果。用户取消时 `files` 为空；多选时每份各一条，
 * 单份失败不影响其余文件。
 */
export interface SourceImportOutcome {
  files: SourceImportItem[];
}

/** 原文未分标段时，「整份文件」作为唯一的投标范围（FR-IMP-06 单标段自动选中）。 */
export const SINGLE_SCOPE_ID = "whole";

export interface ScopeOptions {
  revision: string;
  ready: boolean;
  confirmedId: string | null;
  /** 原文没有明确编号的标段标题：整份文件即一个范围，免选直接确认。 */
  single: boolean;
  candidates: {
    id: string;
    name: string;
    source: {
      fileId: string;
      generation: number;
      ordinal: number;
      label: string;
    };
  }[];
}

export interface WorkingCopy {
  revision: string;
  scopeId: string;
  name: string;
  files: {
    id: string;
    name: string;
    generation: number;
    blocks: SourceBlock[];
  }[];
  addendumDecisions: AddendumDecisionRecord[];
}

export interface RangePreview {
  copy: WorkingCopy;
  token: string;
  version: number | null;
  /** 尚未确认的补遗条款数；大于 0 时不能锁定工作范围。 */
  pendingAddenda: number;
}

/** 从文件夹打开的结果：编号与仍在别处的项目重复时按手工副本处理。 */
export type OpenFolderResult =
  | { kind: "opened"; project: ProjectSummary }
  | { kind: "conflict"; folder: string; name: string };

export interface ProjectBridge {
  watchModelActivity(
    listener: (tasks: import("./model-activity").ModelActivity[]) => void,
  ): () => void;
  listModelTasks(projectId?: string): Promise<SectionModelTask[]>;
  listBatchTasks(projectId?: string): Promise<SectionBatchTask[]>;
  dismissFinishedTasks(): Promise<DismissFinishedTasksResult>;
  /** 日志内容由渲染层按任务记录拼装；保存位置由主进程询问用户。 */
  exportTaskLogs(contents: string): Promise<ExportTaskLogsResult>;
  listAssets(id: string, filter?: AssetListFilter): Promise<ProjectAsset[]>;
  /** 按提示词生成图片内容；已有图片的资源在失败时保留原图。 */
  generateAsset(id: string, assetId: string): Promise<GenerateAssetResult>;
  /** AI 图片：按资源记录里的提示词请求图像模型；请求前由渲染层取得用户确认。 */
  regenerateAsset(
    id: string,
    assetId: string,
    request: RegenerateAssetRequest,
  ): Promise<RegenerateAssetResult>;
  /** 取消排队中或进行中的图片生成；没有这次生成时返回 `false`。 */
  cancelAssetImage(id: string, runId: string): Promise<boolean>;
  /** 任务中心的图片生成记录；省略项目编号时列出所有项目。 */
  listAssetImageTasks(projectId?: string): Promise<AssetImageTask[]>;
  /** 文件由主进程弹出选择框给出；取消选择时返回 `cancelled`。 */
  replaceAsset(id: string, assetId: string): Promise<ReplaceAssetResult>;
  deleteAsset(id: string, assetId: string): Promise<DeleteAssetResult>;
  openAsset(id: string, assetId: string): Promise<void>;
  finalPlan(id: string): Promise<FinalPlan>;
  trialReview(
    id: string,
    key: string,
    scoreId: string,
    revision: string,
    previousGap?: string,
  ): Promise<TrialFinding>;
  applyFinalChanges(
    id: string,
    key: string,
    changes: FinalChange[],
  ): Promise<number>;
  readDraftExportPage(
    id: string,
    styleId?: string,
  ): Promise<DraftExportPageState>;
  /** 定稿会在有任何缺项时失败并说明原因；草稿保留占位照常导出。 */
  publishDraftExport(
    id: string,
    reviewKey: string,
    styleId?: string,
    mode?: DraftExportMode,
  ): Promise<void>;
  revealDraftExport(
    id: string,
    snapshotId: string,
    mode?: DraftExportMode,
  ): Promise<void>;
  checkWordQuality(
    id: string,
    snapshotId: string,
    mode?: DraftExportMode,
  ): Promise<WordQuality>;
  /** 导出件缺失或已被改动时拒绝；系统默认程序打不开时返回 `open_failed`。 */
  openDraftExport(
    id: string,
    snapshotId: string,
    mode?: DraftExportMode,
  ): Promise<OpenDraftExportResult>;
  readSectionContext(
    id: string,
    chapterId: string,
  ): Promise<SectionWritingContext>;
  /** 单节版式报告：只提示，不阻断保存或导出。 */
  readSectionLayout(
    id: string,
    chapterId: string,
  ): Promise<SectionLayoutReport>;
  /** 单节 Word 预览：按当前样式只排这一节，交给系统默认程序打开。 */
  previewSectionWord(
    id: string,
    chapterId: string,
    styleId?: string,
  ): Promise<SectionWordPreviewResult>;
  assistSection(
    id: string,
    chapterId: string,
    request: SectionAssistRequest,
  ): Promise<SectionAssistResult>;
  readSectionModelMaterial(
    id: string,
    chapterId: string,
  ): Promise<SectionModelMaterialReview>;
  readSectionModelRun(
    id: string,
    chapterId: string,
  ): Promise<SectionModelRunState>;
  generateSectionModel(
    id: string,
    chapterId: string,
    request: GenerateSectionModelRequest,
  ): Promise<GenerateSectionModelResult>;
  adoptSectionModel(
    id: string,
    chapterId: string,
    request: AdoptModelSectionRequest,
  ): Promise<AdoptedSectionDraft>;
  cancelSectionModel(
    id: string,
    chapterId: string,
    runId: string,
  ): Promise<boolean>;
  readLengthAdjust(
    id: string,
    chapterId: string,
  ): Promise<SectionLengthAdjustState>;
  readLengthMaterial(
    id: string,
    chapterId: string,
    direction: SectionLengthDirection,
  ): Promise<SectionLengthMaterialReview>;
  adjustLength(
    id: string,
    chapterId: string,
    request: AdjustSectionLengthRequest,
  ): Promise<AdjustSectionLengthResult>;
  adoptLengthAdjust(
    id: string,
    chapterId: string,
    request: AdoptModelSectionRequest,
  ): Promise<AdoptedSectionDraft>;
  cancelLengthAdjust(
    id: string,
    chapterId: string,
    runId: string,
  ): Promise<boolean>;
  listLengthTasks(projectId?: string): Promise<SectionLengthTask[]>;
  readSectionBatchPreview(id: string): Promise<SectionBatchCandidate[]>;
  readSectionBatch(
    id: string,
    batchId?: string,
  ): Promise<SectionBatchState | null>;
  startSectionBatch(
    id: string,
    request: StartSectionBatchRequest,
  ): Promise<StartSectionBatchResult>;
  pauseSectionBatch(
    id: string,
    batchId: string,
  ): Promise<SectionBatchActionResult>;
  resumeSectionBatch(
    id: string,
    batchId: string,
  ): Promise<SectionBatchActionResult>;
  cancelSectionBatch(
    id: string,
    batchId: string,
  ): Promise<SectionBatchActionResult>;
  retrySectionBatchItem(
    id: string,
    batchId: string,
    chapterId: string,
  ): Promise<SectionBatchActionResult>;
  readOfflineRehearsal(
    id: string,
    chapterId: string,
  ): Promise<OfflineRehearsalState>;
  runOfflineRehearsal(
    id: string,
    chapterId: string,
    request: OfflineRehearsalRequest,
  ): Promise<OfflineRehearsalResult>;
  readSectionPlan(
    id: string,
    chapterId: string,
  ): Promise<SectionWritingPlanState>;
  readWritingWordCount(id: string): Promise<WritingWordCountState>;
  readWritingConsistency(id: string): Promise<WritingConsistencyState>;
  readConsistencyModel(id: string): Promise<ConsistencyModelState>;
  runConsistencyModel(
    id: string,
    request: RunConsistencyModelRequest,
  ): Promise<RunConsistencyModelResult>;
  cancelConsistencyModel(id: string, runId: string): Promise<boolean>;
  listConsistencyModelTasks(
    projectId?: string,
  ): Promise<ConsistencyModelTask[]>;
  saveSectionPlan(
    id: string,
    chapterId: string,
    request: SaveSectionPlanRequest,
  ): Promise<SavedSectionPlan>;
  readSectionDraft(id: string, chapterId: string): Promise<SectionDraftState>;
  generateSectionCandidate(
    id: string,
    chapterId: string,
    basisKey: string,
  ): Promise<void>;
  adoptSectionCandidate(
    id: string,
    chapterId: string,
    candidateId: string,
    expectedBodyId: string | null,
  ): Promise<void>;
  saveSectionBodyEdit(
    id: string,
    chapterId: string,
    request: SectionBodyEditRequest,
  ): Promise<void>;
  readServicePeriod(id: string): Promise<ServicePeriodState>;
  confirmServicePeriod(id: string, reviewKey: string): Promise<void>;
  readFactSheet(id: string): Promise<FactSheet>;
  readFactReferences(id: string): Promise<FactReferences>;
  saveFactSheet(
    id: string,
    request: SaveFactSheetRequest,
  ): Promise<SaveFactSheetResult>;
  confirmFactSheet(
    id: string,
    request: ConfirmFactSheetRequest,
  ): Promise<ConfirmFactSheetResult>;
  verifyFactItems(
    id: string,
    request: VerifyFactItemsRequest,
  ): Promise<VerifyFactItemsResult>;
  readPersonSelection(id: string): Promise<PersonSelectionState>;
  listPersonCandidates(
    id: string,
    requirementId: string,
  ): Promise<PersonCandidate[]>;
  savePersonRequirement(
    id: string,
    request: SavePersonRequirementRequest,
  ): Promise<SavePersonRequirementResult>;
  deletePersonRequirement(
    id: string,
    request: DeletePersonRequirementRequest,
  ): Promise<DeletePersonRequirementResult>;
  selectPerson(
    id: string,
    request: SelectPersonRequest,
  ): Promise<SelectPersonResult>;
  clearPersonSelection(
    id: string,
    request: ClearPersonSelectionRequest,
  ): Promise<ClearPersonSelectionResult>;
  readFactDraft(id: string): Promise<FactDraftState>;
  runFactDraft(
    id: string,
    request: RunFactDraftRequest,
  ): Promise<RunFactDraftResult>;
  cancelFactDraft(id: string, runId: string): Promise<boolean>;
  listFactDraftTasks(projectId?: string): Promise<FactDraftTask[]>;
  adoptFactDraft(
    id: string,
    request: AdoptFactDraftRequest,
  ): Promise<AdoptFactDraftResult>;
  readSuboutline(id: string, rootId: string): Promise<SuboutlineState>;
  confirmSuboutline(
    id: string,
    rootId: string,
    request: ConfirmSuboutlineRequest,
  ): Promise<ConfirmSuboutlineResult>;
  readWritingOutline(id: string): Promise<WritingOutlineNode[]>;
  readOutlineReview(id: string): Promise<OutlineReviewState>;
  readOutlineReviewAi(id: string): Promise<OutlineReviewAiState>;
  runOutlineReviewAi(
    id: string,
    request: RunOutlineReviewAiRequest,
  ): Promise<RunOutlineReviewAiResult>;
  cancelOutlineReviewAi(id: string, runId: string): Promise<boolean>;
  listOutlineReviewAiTasks(projectId?: string): Promise<OutlineReviewAiTask[]>;
  saveOutlineReviewDisposition(
    id: string,
    request: SaveOutlineReviewDispositionRequest,
  ): Promise<OutlineReviewState>;
  readOutlineSelection(id: string): Promise<OutlineSelectionState>;
  confirmOutlineSelection(
    id: string,
    reviewKey: string,
    workspaceKey?: string,
  ): Promise<void>;
  readOutlineDraft(id: string): Promise<OutlineDraft | null>;
  readOutlineScoreMappings(id: string): Promise<OutlineScoreMappings | null>;
  saveOutlineScoreMapping(
    id: string,
    request: SaveOutlineScoreMappingRequest,
  ): Promise<void>;
  suggestChapter(
    id: string,
    rootId: string,
    confirmationId: string,
    snapshotId: string | null,
    revision: string,
  ): Promise<import("./suboutline").SuboutlineEditNode[]>;
  suggestInitialOutline(
    id: string,
    revision: string,
    settingsRevision: string,
    adjustment?: import("./outline").OutlineAdjustment,
  ): Promise<import("./outline").InitialOutlineProposal>;
  saveOutlineDraft(
    id: string,
    request: SaveOutlineDraftRequest,
  ): Promise<SaveOutlineDraftResult>;
  flushOutlineDraft(
    id: string,
    request: SaveOutlineDraftRequest,
  ): SaveOutlineDraftResult;
  discardUnsavedOutlineOnClose(): boolean;
  outlineCandidates(
    id: string,
    scopeVersion: number,
    confirmedAt: string,
  ): Promise<import("./outline").OutlineCandidate[]>;
  editAnalysisFields(
    id: string,
    key: import("./analysis-confirmation").EditableFieldKey,
    edit: import("./analysis-confirmation").AnalysisFieldEdit,
  ): Promise<void>;
  editProjectInfo(
    id: string,
    edit: import("./project-info").ProjectInfoEdit,
  ): Promise<void>;
  saveManualConclusion(
    id: string,
    request: ManualConclusionRequest,
  ): Promise<void>;
  confirmAnalysis(
    id: string,
    confirmation: AnalysisConfirmation,
  ): Promise<void>;
  projectOverview(id: string): Promise<SourcedTextState>;
  runProjectOverview(id: string, version: AnalysisRunVersion): Promise<void>;
  responseRequirements(id: string): Promise<ResponseRequirementsState>;
  runResponseRequirements(
    id: string,
    version: AnalysisRunVersion,
  ): Promise<void>;
  purchaser(id: string): Promise<PurchaserState>;
  runPurchaser(id: string, version: AnalysisRunVersion): Promise<void>;
  delivery(id: string): Promise<DeliveryState>;
  runDelivery(id: string, version: AnalysisRunVersion): Promise<void>;
  technicalScores(id: string): Promise<TechnicalScoreState>;
  runTechnicalScores(id: string, version: AnalysisRunVersion): Promise<void>;
  projectInfo(id: string): Promise<ProjectInfoState>;
  tenderState(
    id: string,
    scope: number,
  ): Promise<{
    report: import("./tender-agent").TenderReport | null;
    progress: string | null;
  }>;
  runTenderAgent(id: string, scope: number, revision: string): Promise<void>;
  cancelTenderAgent(id: string, scope: number): Promise<void>;
  reviewTenderFinding(
    id: string,
    request: import("./tender-agent").ReviewFinding,
  ): Promise<void>;
  runProjectInfo(id: string, scopeVersion: AnalysisRunVersion): Promise<void>;
  previewRange(id: string): Promise<RangePreview>;
  confirmRange(id: string, token: string): Promise<number>;
  scopes(id: string): Promise<ScopeOptions>;
  confirmScope(id: string, revision: string, scopeId: string): Promise<void>;
  pingOpenXml(id: string): Promise<import("./openxml").OpenXmlPing>;
  sources(id: string): Promise<ImportedSource[]>;
  removeSource(id: string, sourceId: string): Promise<boolean>;
  setSourceRole(id: string, sourceId: string, role: SourceRole): Promise<void>;
  listAddenda(id: string): Promise<AddendumConflict[]>;
  decideAddendum(
    id: string,
    key: string,
    decision: AddendumDecisionKind,
  ): Promise<void>;
  readConflictModel(id: string): Promise<SourceConflictModelState>;
  readConflictModelMaterial(
    id: string,
  ): Promise<SourceConflictModelMaterialReview>;
  detectConflicts(
    id: string,
    request: RunSourceConflictModelRequest,
  ): Promise<RunSourceConflictModelResult>;
  cancelConflictDetection(id: string, runId: string): Promise<boolean>;
  listConflictTasks(projectId?: string): Promise<SourceConflictModelTask[]>;
  convertSource(id: string, sourceId: string): Promise<void>;
  importSource(
    id: string,
    files?: { name: string; size: number }[],
  ): Promise<SourceImportOutcome>;
  list(): Promise<ProjectSummary[]>;
  open(id: string): Promise<ProjectSummary | null>;
  /** 自选保存位置时传入文件夹路径；省略时使用默认项目目录。模式省略时按独立技术标。 */
  create(
    name: string,
    location?: string,
    mode?: WorkMode,
  ): Promise<ProjectSummary>;
  /** 切换模式前的影响说明；不改数据，供界面确认（FR-统一步骤集合）。 */
  previewModeSwitch(id: string, mode: WorkMode): Promise<ModeSwitchImpact>;
  /** 切换模式并重算步骤集合；有未结束的任务时拒绝并给出数量。 */
  switchMode(id: string, mode: WorkMode): Promise<ProjectSummary>;
  /** 商务字段取值状态、人工事项与最近一次回填运行。 */
  readBusinessFill(id: string): Promise<BusinessFillState>;
  /** 发给模型的取值材料预览；不改数据。 */
  readBusinessFillMaterial(id: string): Promise<BusinessFillMaterialReview>;
  /** 按权威数据幂等取值，不发模型调用。 */
  resolveBusinessAuthorities(id: string): Promise<BusinessFillState>;
  /** 运行一次 AI 取值；回复通过校验后才写回字段。 */
  runBusinessFill(
    id: string,
    request: RunBusinessFillRequest,
  ): Promise<RunBusinessFillResult>;
  cancelBusinessFill(id: string, runId: string): Promise<boolean>;
  /** 人工兜底改值；传 null 清空并回到待处理。 */
  setBusinessFieldValue(
    id: string,
    fieldId: string,
    value: string | null,
  ): Promise<BusinessFillState>;
  /** 审核时标记不适用并给理由；reason 为 null 时撤销，回到待处理。 */
  setBusinessFieldNa(
    id: string,
    fieldId: string,
    reason: string | null,
  ): Promise<BusinessFillState>;
  /** 按当前上游版本复核某个字段，清掉它的待复核标记，不改值。 */
  reviewBusinessField(id: string, fieldId: string): Promise<BusinessFillState>;
  /** 以空白底稿幂等生成带字段值的 DOCX；返回项目内相对路径与留白清单。 */
  buildBusinessFilledDraft(id: string): Promise<BusinessFilledDraftResult>;
  /** 用系统默认程序打开最近生成的回填底稿。 */
  openBusinessFilledDraft(id: string): Promise<boolean>;
  /** 报价分项、合计、大写与校验问题。 */
  readPricing(id: string): Promise<PricingState>;
  /** 新增或编辑一个报价分项；金额由程序算，任何改动都撤销报价确认。 */
  pickPricingWorkbook(): Promise<SourceBlock[] | null>;
  appendPricingItems(
    id: string,
    items: PricingItemInput[],
  ): Promise<PricingState>;
  savePricingItem(id: string, input: PricingItemInput): Promise<PricingState>;
  deletePricingItem(id: string, itemId: string): Promise<PricingState>;
  /** 填申报总价、样表大写金额与含税说明；空串表示清空。 */
  setPricingDeclared(
    id: string,
    input: PricingDeclaredInput,
  ): Promise<PricingState>;
  /** 合计、差额与大小写一致后才确认；报价数字始终由人工给出。 */
  confirmPricing(id: string): Promise<PricingState>;
  /** 规则表（评分索引 / 偏离）状态；无目录确认时 tables 为空。 */
  readRuleTables(id: string): Promise<RuleTablesState>;
  /** 按当前评分映射与正文重新编制行骨架；保留人工改过的叙述格。 */
  buildRuleTables(id: string): Promise<RuleTablesState>;
  /** 改某一可编辑格；改动后撤销该表确认。 */
  updateRuleTableCell(
    id: string,
    input: UpdateRuleTableCellInput,
  ): Promise<RuleTablesState>;
  /** 全部规则表无阻断问题后确认；确认后进入导出快照。 */
  confirmRuleTables(id: string): Promise<RuleTablesState>;
  /** 按当前上游复核规则表，清掉待复核标记，不改行内容。 */
  reviewRuleTable(id: string, tableId: string): Promise<RuleTablesState>;
  /** AI 起草叙述格的材料预览。 */
  readRuleTableDraftMaterial(id: string): Promise<RuleTableDraftMaterialReview>;
  /** 运行一次规则表叙述格 AI 起草。 */
  runRuleTableDraft(
    id: string,
    request: RunRuleTableDraftRequest,
  ): Promise<RunRuleTableDraftResult>;

  /** 当前项目的投标模板摘要；尚未导入底稿时为 `null`。 */
  readTemplate(id: string): Promise<TemplateSummary | null>;
  /** 由主进程弹出文件选择框，导入商务底稿并建立章节范围。 */
  importTemplateDraft(id: string): Promise<ImportTemplateResult>;
  /**
   * 从项目已导入的招标 Word 原件抽出「投标文件格式」章并建成模版。
   * 找不到格式章或没有 DOCX 原件时返回 `invalid`。
   */
  extractTemplateFromTender(
    id: string,
    options?: TemplateExtractOptions,
  ): Promise<ImportTemplateResult>;
  /** 用本地规则重扫当前底稿的字段候选。 */
  scanTemplateFields(id: string): Promise<TemplateSummary>;
  /** 字段分类的状态与最近一次运行。 */
  readTemplateClassify(id: string): Promise<TemplateClassifyState>;
  /** 发送给模型的材料预览；不改数据。 */
  readTemplateClassifyMaterial(
    id: string,
  ): Promise<TemplateClassifyMaterialReview>;
  /** 改名称、归属、填写方式、类型、必填与签章位。 */
  updateTemplateField(
    id: string,
    fieldId: string,
    patch: TemplateFieldPatch,
  ): Promise<TemplateSummary>;
  /** 合并同名同义字段，合并后共用一个值。 */
  mergeTemplateFields(
    id: string,
    fieldIds: string[],
    name: string,
  ): Promise<TemplateSummary>;
  /** 把一个字段拆成多个不同含义的字段。 */
  splitTemplateField(
    id: string,
    fieldId: string,
    parts: string[],
  ): Promise<TemplateSummary>;
  /** 标记不适用并记理由；传 null 撤销不适用。 */
  setTemplateFieldNa(
    id: string,
    fieldId: string | string[],
    reason: string | null,
  ): Promise<TemplateSummary>;
  /** 确认字段清单并完成投标模板步骤；未确认不能回填。 */
  confirmTemplate(id: string): Promise<TemplateSummary>;
  /** 撤销确认，回到可编辑状态。 */
  reopenTemplate(id: string): Promise<TemplateSummary>;
  /** 预览每章字段导出后的样子，只读。 */
  previewTemplateChapter(
    id: string,
    chapterId: string,
  ): Promise<TemplateChapterPreview>;
  /** 运行字段分类；建议通过校验后才写回字段定义。 */
  runTemplateClassify(
    id: string,
    request: RunTemplateClassifyRequest,
  ): Promise<RunTemplateClassifyResult>;
  cancelTemplateClassify(id: string, runId: string): Promise<boolean>;
  /** 由主进程弹出文件夹选择框，返回用户选定的保存位置；取消时为空。 */
  chooseProjectLocation(): Promise<string | null>;
  /** 由主进程弹出文件夹选择框并打开其中的项目；取消时为空。 */
  openProjectFolder(): Promise<OpenFolderResult | null>;
  /** 编号重复的文件夹改用新编号作为副本打开，并记住它的位置。 */
  openProjectFolderAsCopy(folder: string): Promise<ProjectSummary>;
  /** 应用内复制：副本使用新编号和独立文件夹，可单独打开；省略位置时落在默认项目目录。 */
  copy(id: string, location?: string): Promise<ProjectSummary>;
  /** 重命名只改项目名称和最后修改时间，文件夹与编号不变。 */
  rename(id: string, name: string): Promise<void>;
  /** 归档只改状态，文件夹不动；传入 false 时取消归档。 */
  archive(id: string, archived: boolean): Promise<void>;
  /** 二次确认后把项目文件夹移入回收站目录，不永久删除。 */
  remove(id: string, confirm: boolean): Promise<void>;
}
