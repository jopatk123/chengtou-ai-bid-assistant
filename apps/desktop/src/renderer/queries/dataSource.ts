import type { ExportState } from "./export";
import type { DemoFactSheet } from "./facts";
import type { Library } from "./library";
import type { OutlineReview } from "./outline";
import type { AppSettings } from "./settings";
import type { TaskRecord } from "./tasks";
import { toBatchTaskRecord } from "./batchTasks";
import { toDraftAiCall, toDraftTaskRecord } from "./factDraft";
import { toImageAiCall, toImageTaskRecord } from "./imageTasks";
import { toLengthAiCall, toLengthTaskRecord } from "./lengthTasks";
import { toAiCall, toTaskRecord } from "./modelTasks";
import { toReviewAiCall, toReviewTaskRecord } from "./outlineReviewAi";
import { buildTodos, toTodoTask } from "./todos";
import { toConflictAiCall, toConflictTaskRecord } from "./sourceConflictModel";
import {
  toConsistencyAiCall,
  toConsistencyTaskRecord,
} from "./writingConsistencyModel";
import { detectTenderKind } from "@chengtou/contracts";
import type { ProjectSummary, WorkbenchSnapshot } from "./viewModels";
import type { Chapter, WritingOverview } from "./writing";

export type UiDataSource = {
  listProjects(): Promise<ProjectSummary[]>;
  getWorkbench(projectId: string): Promise<WorkbenchSnapshot | null>;
  getOutlineReview(projectId: string): Promise<OutlineReview | null>;
  getFacts(projectId: string): Promise<DemoFactSheet | null>;
  getChapter(projectId: string, nodeId: string): Promise<Chapter | null>;
  getWritingOverview(projectId: string): Promise<WritingOverview | null>;
  getExportState(projectId: string): Promise<ExportState | null>;
  listTasks(): Promise<TaskRecord[]>;
  getLibrary(): Promise<Library>;
  getSettings(): Promise<AppSettings | null>;
};

function manualFields(manual?: import("@chengtou/contracts").ManualConclusion) {
  return manual
    ? {
        state: manual.state,
        reason: manual.reason,
        userEdited: true,
        body: undefined,
      }
    : {};
}

const localSource: UiDataSource = {
  listProjects: () => window.projects.list(),
  async getWorkbench(id) {
    const project = await window.projects.open(id);
    if (!project) return null;
    const [
      info,
      technical,
      delivery,
      purchaser,
      responseRequirements,
      projectOverview,
      modelTasks,
      lengthTasks,
      batchTasks,
      reviewTasks,
      draftTasks,
      consistencyTasks,
      conflictTasks,
      imageTasks,
      addenda,
      personSelection,
      facts,
      template,
    ] = await Promise.all([
      window.projects.projectInfo(id),
      window.projects.technicalScores(id),
      window.projects.delivery(id),
      window.projects.purchaser(id),
      window.projects.responseRequirements(id),
      window.projects.projectOverview(id),
      window.projects.listModelTasks(id),
      window.projects.listLengthTasks(id),
      window.projects.listBatchTasks(id),
      window.projects.listOutlineReviewAiTasks(id),
      window.projects.listFactDraftTasks(id),
      window.projects.listConsistencyModelTasks(id),
      window.projects.listConflictTasks(id),
      window.projects.listAssetImageTasks(id),
      window.projects.listAddenda(id),
      window.projects.readPersonSelection(id),
      window.projects.readFactSheet(id),
      window.projects.readTemplate(id),
    ]);
    const scores = technical.result;
    const items =
      scores?.items.map((item) => ({
        id: item.id,
        category: "technical" as const,
        name: item.name,
        points: item.points,
        criterion: item.criterion,
        source: {
          ...scores.sources[item.sourceKey],
          row: item.row,
          label: scores.sources[item.sourceKey].label + " · 行 " + item.row,
        },
      })) ?? [];

    const result = info.result;
    const sources = (await window.projects.sources(id)).map((file) => ({
      ...file,
      blockCount: file.blocks.length,
    }));
    const tasks = [
      ...modelTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({ ...toTaskRecord(task), step: "writing" as const })),
      ...lengthTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({
          ...toLengthTaskRecord(task),
          step: "writing" as const,
        })),
      ...batchTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({
          ...toBatchTaskRecord(task),
          step: "writing" as const,
        })),
      ...reviewTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({
          ...toReviewTaskRecord(task),
          step: "outline" as const,
        })),
      ...draftTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({
          ...toDraftTaskRecord(task),
          step: "facts" as const,
        })),
      ...consistencyTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({
          ...toConsistencyTaskRecord(task),
          step: "writing" as const,
        })),
      ...conflictTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({
          ...toConflictTaskRecord(task),
          step: "import" as const,
        })),
      ...imageTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({
          ...toImageTaskRecord(task),
          step: "writing" as const,
        })),
    ].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return {
      project,
      savedAt: project.updatedAt,
      tenderKind: detectTenderKind(
        sources
          .filter((file) => file.role === "tender")
          .flatMap((file) => file.blocks.map((block) => block.text)),
      ),
      outline: [],
      sources,
      scopeOptions: await window.projects.scopes(id),
      bidScopes: [],
      addenda,
      projectInfo: info,
      technicalScores: technical,
      delivery,
      purchaser,
      projectOverview,
      responseRequirements,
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
          userEdited: result?.userEdited,
          ...manualFields(result?.manual),
        },
        {
          key: "techRequirements",
          title: "技术评分要求",
          group: "scoring",
          required: true,
          state: scores ? (scores.error ? "failed" : "found") : "not_run",
          error: scores?.error,
          body:
            scores && !scores.error
              ? {
                  kind: "scores",
                  scoreItemIds: items.map((item) => item.id),
                  items,
                  rules: scores.rules.map((rule) => ({
                    text: rule.text,
                    source: {
                      ...scores.sources[rule.sourceKey],
                      row: rule.row,
                      label:
                        scores.sources[rule.sourceKey].label +
                        " · 行 " +
                        rule.row,
                    },
                  })),
                }
              : undefined,
          userEdited: scores?.userEdited,
          ...manualFields(scores?.manual),
        },
        {
          key: "projectOverview",
          title: "项目概述",
          group: "project",
          required: true,
          state: projectOverview.result
            ? projectOverview.result.error
              ? "failed"
              : "found"
            : "not_run",
          error: projectOverview.result?.error,
          body:
            projectOverview.result && !projectOverview.result.error
              ? {
                  kind: "clauses",
                  label: "项目概述原文",
                  clauses: projectOverview.result.clauses,
                }
              : undefined,
          userEdited: projectOverview.result?.userEdited,
          ...manualFields(projectOverview.result?.manual),
        },
        {
          key: "responseFileRequirements",
          title: "响应文件要求",
          group: "qualification",
          required: true,
          state: responseRequirements.result
            ? responseRequirements.result.error
              ? "failed"
              : "found"
            : "not_run",
          error: responseRequirements.result?.error,
          body:
            responseRequirements.result && !responseRequirements.result.error
              ? {
                  kind: "clauses",
                  label: "响应文件要求条款",
                  clauses: responseRequirements.result.clauses,
                }
              : undefined,
          userEdited: responseRequirements.result?.userEdited,
          ...manualFields(responseRequirements.result?.manual),
        },
        {
          key: "partAInfo",
          title: "甲方信息",
          group: "project",
          required: true,
          state: purchaser.result
            ? purchaser.result.error
              ? "failed"
              : "found"
            : "not_run",
          error: purchaser.result?.error,
          body:
            purchaser.result && !purchaser.result.error
              ? { kind: "fields", fields: purchaser.result.fields }
              : undefined,
          userEdited: purchaser.result?.userEdited,
          ...manualFields(purchaser.result?.manual),
        },
        {
          key: "deliveryAndServiceRequirements",
          title: "交货和服务要求",
          group: "delivery",
          required: true,
          state: delivery.result
            ? delivery.result.error
              ? "failed"
              : "found"
            : "not_run",
          error: delivery.result?.error,
          body:
            delivery.result && !delivery.result.error
              ? { kind: "fields", fields: delivery.result.fields }
              : undefined,
          userEdited: delivery.result?.userEdited,
          ...manualFields(delivery.result?.manual),
        },
      ],
      scoreItems:
        scores && technical.lockedVersion === scores.scopeVersion ? items : [],
      tasks,
      // 待办把步骤门禁、转换失败、补遗、失败任务、事实缺值和人员缺口汇总到一处（FR-PRJ-06）。
      todos: buildTodos({
        steps: project.steps,
        blockingScoreCount: project.blockingScoreCount,
        sources,
        addenda,
        tasks: tasks.map(toTodoTask),
        personSelection,
        facts,
      }),
      // 调用追溯不随任务列表清理，章节仍能查到生成时的调用。
      aiCalls: [
        ...modelTasks.flatMap(toAiCall),
        ...lengthTasks.flatMap(toLengthAiCall),
        ...reviewTasks.flatMap(toReviewAiCall),
        ...draftTasks.flatMap(toDraftAiCall),
        ...consistencyTasks.flatMap(toConsistencyAiCall),
        ...conflictTasks.flatMap(toConflictAiCall),
        ...imageTasks.flatMap(toImageAiCall),
      ],
      template,
    };
  },
  getOutlineReview: async () => null,
  getFacts: async () => null,
  getChapter: async () => null,
  getWritingOverview: async () => null,
  getExportState: async () => null,
  listTasks: async () => {
    const [
      modelTasks,
      lengthTasks,
      batchTasks,
      reviewTasks,
      draftTasks,
      consistencyTasks,
      conflictTasks,
      imageTasks,
    ] = await Promise.all([
      window.projects.listModelTasks(),
      window.projects.listLengthTasks(),
      window.projects.listBatchTasks(),
      window.projects.listOutlineReviewAiTasks(),
      window.projects.listFactDraftTasks(),
      window.projects.listConsistencyModelTasks(),
      window.projects.listConflictTasks(),
      window.projects.listAssetImageTasks(),
    ]);
    return [
      ...modelTasks.filter((task) => !task.dismissedAt).map(toTaskRecord),
      ...lengthTasks
        .filter((task) => !task.dismissedAt)
        .map(toLengthTaskRecord),
      ...batchTasks.filter((task) => !task.dismissedAt).map(toBatchTaskRecord),
      ...batchTasks
        .filter((task) => !task.dismissedAt)
        .map((task) => ({
          ...toBatchTaskRecord(task),
          step: "writing" as const,
        })),
      ...reviewTasks
        .filter((task) => !task.dismissedAt)
        .map(toReviewTaskRecord),
      ...draftTasks.filter((task) => !task.dismissedAt).map(toDraftTaskRecord),
      ...consistencyTasks
        .filter((task) => !task.dismissedAt)
        .map(toConsistencyTaskRecord),
      ...conflictTasks
        .filter((task) => !task.dismissedAt)
        .map(toConflictTaskRecord),
      ...imageTasks.filter((task) => !task.dismissedAt).map(toImageTaskRecord),
    ].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  },
  getLibrary: async () => {
    const [
      company,
      certificates,
      employees,
      performances,
      images,
      knowledge,
      styles,
    ] = await Promise.all([
      window.library.getProfile(),
      window.library.listCertificates(),
      window.library.listEmployees(),
      window.library.listPerformances(),
      window.library.listAssets(),
      window.library.listKnowledge(),
      window.library.listStyles(),
    ]);
    return {
      company,
      certificates,
      employees,
      performances,
      images,
      knowledge,
      styles,
    };
  },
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
