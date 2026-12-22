import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import type {
  AdjustSectionLengthRequest,
  AdoptModelSectionRequest,
  DismissFinishedTasksResult,
  ExportTaskLogsResult,
  GenerateSectionModelRequest,
  OfflineRehearsalRequest,
  RunConsistencyModelRequest,
  SaveSectionPlanRequest,
  SectionAssistRequest,
  SectionBodyEditRequest,
  StartSectionBatchRequest,
} from "@chengtou/contracts";
import { join } from "node:path";
import { assistSection } from "./section-assist";
import {
  adoptModelSectionCandidate,
  adoptSectionCandidate,
  generateSectionCandidate,
  readSectionDraft,
  saveSectionBodyEdit,
} from "./section-draft";
import {
  buildSectionWordPreview,
  writeSectionWordPreview,
} from "./section-word-preview";
import { readSectionLayoutReport } from "./section-layout-report";
import { readSectionModelMaterialReview } from "./section-model-material";
import { readSectionWritingContext } from "./section-context";
import {
  isSectionLengthDirection,
  readSectionLengthMaterialReview,
} from "./section-length-material";
import { adoptSectionLength } from "./section-length-adopt";
import { dismissFinishedTasks } from "./dismiss-finished-tasks";
import { taskLogFileName, writeTaskLogFile } from "./task-log-file";
import {
  readOfflineRehearsal,
  runOfflineRehearsal,
} from "./section-offline-rehearsal";
import { readSectionWritingPlan, saveSectionWritingPlan } from "./section-plan";
import { readWritingWordCount } from "./section-word-count";
import { readWritingConsistency } from "./consistency-ledger";
import type { SectionModelRunner } from "./section-model-runner";
import type { SectionLengthRunner } from "./section-length-runner";
import type { SectionBatchRunner } from "./section-batch-runner";
import type { ConsistencyModelRunner } from "./consistency-model-runner";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import type { liveText } from "../../infra/ai/live-models";
import { resolveDraftExportStyle } from "../export/draft-export-file";
import {
  forProject,
  listAcrossProjects,
  type IpcContext,
} from "../../infra/ipc/context";

/** 正文写作：小节上下文、模型起草与采用、字数调整、批量生成、离线演练、一致性核对与任务中心。 */
export function registerWritingIpc(deps: {
  ctx: IpcContext;
  libraryFile: string;
  textModelSettings: TextModelSettingsStore;
  liveText: typeof liveText;
  modelRunner: SectionModelRunner;
  lengthRunner: SectionLengthRunner;
  batchRunner: SectionBatchRunner;
  consistencyModelRunner: ConsistencyModelRunner;
}) {
  const { ctx, libraryFile, textModelSettings } = deps;
  const { modelRunner, lengthRunner, batchRunner, consistencyModelRunner } =
    deps;
  const project = forProject(ctx);

  ipcMain.handle(
    "writing.readSectionContext",
    project((folder, chapterId: string) =>
      readSectionWritingContext(folder, chapterId),
    ),
  );
  ipcMain.handle(
    "writing.previewSectionWord",
    project(async (folder, chapterId: string, styleId?: string) => {
      const style = resolveDraftExportStyle({ libraryFile, styleId });
      if (style === null) return { status: "style_required" as const };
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
    }),
  );
  ipcMain.handle(
    "writing.readSectionLayout",
    project((folder, chapterId: string) =>
      readSectionLayoutReport(folder, chapterId),
    ),
  );
  ipcMain.handle(
    "writing.readSectionModelMaterial",
    project((folder, chapterId: string) =>
      readSectionModelMaterialReview(folder, chapterId),
    ),
  );
  ipcMain.handle(
    "writing.assistSection",
    project((folder, chapterId: string, request: SectionAssistRequest) =>
      assistSection(
        folder,
        chapterId,
        request,
        textModelSettings,
        deps.liveText("正文审校"),
      ),
    ),
  );
  ipcMain.handle("writing.listModelTasks", (_, id?: string) =>
    listAcrossProjects(
      ctx,
      id,
      (folder, projectId) => modelRunner.list(folder, projectId),
      "无法读取项目的模型任务",
      (task) => task.startedAt,
    ),
  );
  ipcMain.handle(
    "writing.readSectionModelRun",
    project((folder, chapterId: string) => modelRunner.read(folder, chapterId)),
  );
  ipcMain.handle(
    "writing.generateSectionModel",
    project((folder, chapterId: string, request: GenerateSectionModelRequest) =>
      modelRunner.generate(folder, chapterId, request),
    ),
  );
  ipcMain.handle(
    "writing.adoptSectionModel",
    project((folder, chapterId: string, request: AdoptModelSectionRequest) =>
      adoptModelSectionCandidate(folder, chapterId, request),
    ),
  );
  ipcMain.handle(
    "writing.cancelSectionModel",
    project((folder, chapterId: string, runId: string) =>
      modelRunner.cancel(folder, chapterId, runId),
    ),
  );
  ipcMain.handle(
    "writing.readLengthAdjust",
    project((folder, chapterId: string) =>
      lengthRunner.read(folder, chapterId),
    ),
  );
  ipcMain.handle(
    "writing.readLengthMaterial",
    project((folder, chapterId: string, direction: unknown) => {
      if (!isSectionLengthDirection(direction))
        throw new Error("字数调整方向无效。");
      return readSectionLengthMaterialReview(folder, chapterId, direction);
    }),
  );
  ipcMain.handle(
    "writing.adjustLength",
    project((folder, chapterId: string, request: AdjustSectionLengthRequest) =>
      lengthRunner.adjust(folder, chapterId, request),
    ),
  );
  ipcMain.handle(
    "writing.adoptLengthAdjust",
    project((folder, chapterId: string, request: AdoptModelSectionRequest) =>
      adoptSectionLength(folder, chapterId, request),
    ),
  );
  ipcMain.handle(
    "writing.cancelLengthAdjust",
    project((folder, chapterId: string, runId: string) =>
      lengthRunner.cancel(folder, chapterId, runId),
    ),
  );
  ipcMain.handle("writing.listLengthTasks", (_, id?: string) =>
    listAcrossProjects(
      ctx,
      id,
      (folder, projectId) => lengthRunner.list(folder, projectId),
      "无法读取项目的字数调整任务",
      (task) => task.startedAt,
    ),
  );
  ipcMain.handle(
    "writing.readSectionBatchPreview",
    project((folder) => batchRunner.preview(folder)),
  );
  ipcMain.handle(
    "writing.readSectionBatch",
    project((folder, batchId?: string) => batchRunner.read(folder, batchId)),
  );
  ipcMain.handle(
    "writing.startSectionBatch",
    project((folder, request: StartSectionBatchRequest) =>
      batchRunner.start(folder, request),
    ),
  );
  ipcMain.handle(
    "writing.pauseSectionBatch",
    project((folder, batchId: string) => batchRunner.pause(folder, batchId)),
  );
  ipcMain.handle(
    "writing.resumeSectionBatch",
    project((folder, batchId: string) => batchRunner.resume(folder, batchId)),
  );
  ipcMain.handle(
    "writing.cancelSectionBatch",
    project((folder, batchId: string) => batchRunner.cancel(folder, batchId)),
  );
  ipcMain.handle(
    "writing.retrySectionBatchItem",
    project((folder, batchId: string, chapterId: string) =>
      batchRunner.retry(folder, batchId, chapterId),
    ),
  );
  ipcMain.handle("writing.listBatchTasks", (_, id?: string) =>
    listAcrossProjects(
      ctx,
      id,
      (folder, projectId) => batchRunner.list(folder, projectId),
      "无法读取项目的批量任务",
      (task) => task.createdAt,
    ),
  );
  ipcMain.handle(
    "writing.dismissFinishedTasks",
    (): DismissFinishedTasksResult => {
      let dismissed = 0;
      let skipped = 0;
      for (const id of ctx.listProjectIds()) {
        try {
          dismissed += dismissFinishedTasks(ctx.projectFolder(id));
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
    project((folder, chapterId: string) =>
      readOfflineRehearsal(folder, chapterId),
    ),
  );
  ipcMain.handle(
    "writing.runOfflineRehearsal",
    project((folder, chapterId: string, request: OfflineRehearsalRequest) =>
      runOfflineRehearsal(folder, chapterId, request),
    ),
  );
  ipcMain.handle(
    "writing.readSectionPlan",
    project((folder, chapterId: string) =>
      readSectionWritingPlan(folder, chapterId),
    ),
  );
  ipcMain.handle(
    "writing.readWordCount",
    project((folder) => readWritingWordCount(folder)),
  );
  ipcMain.handle(
    "writing.readConsistency",
    project((folder) => readWritingConsistency(folder)),
  );
  ipcMain.handle(
    "writing.readConsistencyModel",
    project((folder) => consistencyModelRunner.read(folder)),
  );
  ipcMain.handle(
    "writing.runConsistencyModel",
    project((folder, request: RunConsistencyModelRequest) =>
      consistencyModelRunner.run(folder, request),
    ),
  );
  ipcMain.handle(
    "writing.cancelConsistencyModel",
    project((folder, runId: string) =>
      consistencyModelRunner.cancel(folder, runId),
    ),
  );
  ipcMain.handle("writing.listConsistencyModelTasks", (_, id?: string) =>
    listAcrossProjects(
      ctx,
      id,
      (folder, projectId) => consistencyModelRunner.list(folder, projectId),
      "无法读取项目的一致性核对任务",
      (task) => task.startedAt,
    ),
  );
  ipcMain.handle(
    "writing.saveSectionPlan",
    project((folder, chapterId: string, request: SaveSectionPlanRequest) =>
      saveSectionWritingPlan(folder, chapterId, request),
    ),
  );
  ipcMain.handle(
    "writing.readSectionDraft",
    project((folder, chapterId: string) => readSectionDraft(folder, chapterId)),
  );
  ipcMain.handle(
    "writing.generateSectionCandidate",
    project((folder, chapterId: string, basisKey: string) => {
      generateSectionCandidate(folder, chapterId, basisKey);
    }),
  );
  ipcMain.handle(
    "writing.adoptSectionCandidate",
    project(
      (
        folder,
        chapterId: string,
        candidateId: string,
        expectedBodyId: string | null,
      ) => {
        adoptSectionCandidate(folder, chapterId, candidateId, expectedBodyId);
      },
    ),
  );
  ipcMain.handle(
    "writing.saveSectionBodyEdit",
    project((folder, chapterId: string, request: SectionBodyEditRequest) => {
      saveSectionBodyEdit(folder, chapterId, request);
    }),
  );
}
