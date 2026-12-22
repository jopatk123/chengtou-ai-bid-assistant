import { ipcMain, shell } from "electron";
import type { DraftExportMode } from "@chengtou/contracts";
import { checkWordQuality } from "./word-quality";
import { finalPlan, applyFinalChanges } from "../writing/final-repairs";
import { trialReview } from "../writing/trial-review";
import {
  draftDeliveryPath,
  publishDraftExport,
  readDraftExportPage,
  verifiedDraftExportPath,
} from "./draft-export-file";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import type { liveText } from "../../infra/ai/live-models";
import { forProject, type IpcContext } from "../../infra/ipc/context";

/** 复核与导出：终审计划、模拟评审、批量修复、草稿/定稿导出与打开。 */
export function registerExportIpc(deps: {
  ctx: IpcContext;
  libraryFile: string;
  textModelSettings: TextModelSettingsStore;
  liveText: typeof liveText;
}) {
  const { ctx, libraryFile, textModelSettings } = deps;
  const project = forProject(ctx);

  ipcMain.handle(
    "export.wordQuality",
    project(async (folder, snapshotId: string, mode?: DraftExportMode) =>
      checkWordQuality(await verifiedDraftExportPath(folder, snapshotId, mode)),
    ),
  );
  ipcMain.handle(
    "export.finalPlan",
    project((folder) => finalPlan(folder)),
  );
  ipcMain.handle(
    "export.trialReview",
    project((folder, key, scoreId, revision, previousGap) =>
      trialReview(
        folder,
        key,
        scoreId,
        revision,
        textModelSettings,
        deps.liveText("模拟评审"),
        previousGap,
      ),
    ),
  );
  ipcMain.handle(
    "export.applyFinalChanges",
    project((folder, key, changes) => applyFinalChanges(folder, key, changes)),
  );
  ipcMain.handle(
    "export.readDraft",
    project((folder, styleId?: string) =>
      readDraftExportPage(folder, { libraryFile, styleId }),
    ),
  );
  ipcMain.handle(
    "export.publishDraft",
    project(
      (folder, reviewKey: string, styleId?: string, mode?: DraftExportMode) =>
        publishDraftExport(folder, reviewKey, { libraryFile, styleId, mode }),
    ),
  );
  ipcMain.handle(
    "export.revealDraft",
    project(async (folder, snapshotId: string, mode?: DraftExportMode) => {
      shell.showItemInFolder(await draftDeliveryPath(folder, snapshotId, mode));
    }),
  );
  ipcMain.handle(
    "export.openDraft",
    project(async (folder, snapshotId: string, mode?: DraftExportMode) => {
      const path = await draftDeliveryPath(folder, snapshotId, mode);
      // 导出件交给系统默认的办公软件打开。
      return (await shell.openPath(path)) === ""
        ? { status: "opened" }
        : { status: "open_failed" };
    }),
  );
}
