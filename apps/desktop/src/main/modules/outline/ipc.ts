import { BrowserWindow, dialog, ipcMain } from "electron";
import type {
  ConfirmSuboutlineRequest,
  OutlineAdjustment,
  RunOutlineReviewAiRequest,
  SaveOutlineDraftRequest,
  SaveOutlineReviewDispositionRequest,
  SaveOutlineScoreMappingRequest,
} from "@chengtou/contracts";
import {
  readOutlineScoreMappings,
  saveOutlineScoreMapping,
} from "./outline-score-mapping";
import { confirmSuboutline, readSuboutline } from "./suboutline";
import { readWritingOutline } from "./writing-outline";
import {
  readOutlineReview,
  saveOutlineReviewDisposition,
} from "./outline-review";
import { suggestChapter } from "./suggest-chapter";
import { suggestInitialOutline } from "./initial-outline";
import type { OutlineReviewAiRunner } from "./outline-review-ai-runner";
import {
  confirmOutlineSelection,
  confirmSavedOutline,
  readOutlineSelection,
} from "./outline-confirmation";
import { readOutlineDraft, saveOutlineDraft } from "./outline-draft";
import { outlineCandidates } from "./outline-candidates";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import type { liveText } from "../../infra/ai/live-models";
import {
  forProject,
  listAcrossProjects,
  type IpcContext,
} from "../../infra/ipc/context";

/** 目录：AI 生成与细化、评分映射、审核意见处理、确认与草稿保存。 */
export function registerOutlineIpc(deps: {
  ctx: IpcContext;
  textModelSettings: TextModelSettingsStore;
  liveText: typeof liveText;
  reviewAiRunner: OutlineReviewAiRunner;
}) {
  const { ctx, textModelSettings } = deps;
  const project = forProject(ctx);

  /** 按配置版本取文本模型；配置已变化时让界面刷新而不是用过期配置继续。 */
  function selectModel(revision: string, message: string) {
    const selected = textModelSettings.select(revision);
    if (selected.status !== "ready") throw new Error(message);
    return selected.model;
  }

  ipcMain.handle(
    "outline.readScoreMappings",
    project((folder) => readOutlineScoreMappings(folder)),
  );
  ipcMain.handle(
    "outline.saveScoreMapping",
    project((folder, request: SaveOutlineScoreMappingRequest) =>
      saveOutlineScoreMapping(folder, request),
    ),
  );
  ipcMain.handle(
    "outline.readSuboutline",
    project((folder, rootId: string) => readSuboutline(folder, rootId)),
  );
  ipcMain.handle(
    "outline.confirmSuboutline",
    project((folder, rootId: string, request: ConfirmSuboutlineRequest) =>
      confirmSuboutline(folder, rootId, request),
    ),
  );
  ipcMain.handle(
    "outline.readWritingOutline",
    project((folder) => readWritingOutline(folder)),
  );
  ipcMain.handle(
    "outline.readReview",
    project((folder) => readOutlineReview(folder)),
  );
  ipcMain.handle(
    "outline.suggestChapter",
    project(
      async (
        folder,
        rootId: string,
        confirmationId: string,
        snapshotId: string | null,
        revision: string,
      ) =>
        suggestChapter(
          folder,
          rootId,
          confirmationId,
          snapshotId,
          selectModel(revision, "文本模型配置已变化，请刷新。"),
          deps.liveText("细化章节"),
        ),
    ),
  );
  ipcMain.handle(
    "outline.suggestInitial",
    project(
      async (
        folder,
        revision: string,
        settingsRevision: string,
        adjustment?: OutlineAdjustment,
      ) =>
        suggestInitialOutline(
          folder,
          revision,
          selectModel(settingsRevision, "文本模型未配置或配置已改变，请刷新。"),
          deps.liveText("生成目录"),
          adjustment,
        ),
    ),
  );
  ipcMain.handle(
    "outline.readReviewAi",
    project((folder) => deps.reviewAiRunner.read(folder)),
  );
  ipcMain.handle(
    "outline.runReviewAi",
    project((folder, request: RunOutlineReviewAiRequest) =>
      deps.reviewAiRunner.run(folder, request),
    ),
  );
  ipcMain.handle(
    "outline.cancelReviewAi",
    project((folder, runId: string) =>
      deps.reviewAiRunner.cancel(folder, runId),
    ),
  );
  ipcMain.handle("outline.listReviewAiTasks", (_, id?: string) =>
    listAcrossProjects(
      ctx,
      id,
      (folder, projectId) => deps.reviewAiRunner.list(folder, projectId),
      "无法读取项目的目录审核任务",
      (task) => task.startedAt,
    ),
  );
  ipcMain.handle(
    "outline.saveReviewDisposition",
    project((folder, request: SaveOutlineReviewDispositionRequest) =>
      saveOutlineReviewDisposition(folder, request),
    ),
  );
  ipcMain.handle(
    "outline.readSelection",
    project((folder) => readOutlineSelection(folder, true)),
  );
  ipcMain.handle(
    "outline.confirmSelection",
    project((folder, reviewKey: string, workspaceKey?: string) => {
      confirmOutlineSelection(folder, reviewKey, workspaceKey);
    }),
  );
  ipcMain.handle(
    "outline.readDraft",
    project((folder) => readOutlineDraft(folder)),
  );
  ipcMain.handle(
    "outline.saveDraft",
    project((folder, request: SaveOutlineDraftRequest) =>
      saveOutlineDraft(
        folder,
        request,
        request.confirmOnSave && request.replaceKey
          ? confirmSavedOutline
          : undefined,
      ),
    ),
  );
  // 窗口关闭前同步落盘：渲染层用 sendSync 等结果，失败也要回一个值避免卡住。
  ipcMain.on(
    "outline.flushDraft",
    (event, id: string, request: SaveOutlineDraftRequest) => {
      try {
        event.returnValue = saveOutlineDraft(ctx.projectFolder(id), request);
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
    project((folder, scopeVersion: number, confirmedAt: string) =>
      outlineCandidates(folder, scopeVersion, confirmedAt),
    ),
  );
}
