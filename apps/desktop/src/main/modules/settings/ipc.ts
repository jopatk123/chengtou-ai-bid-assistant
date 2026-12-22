import { ipcMain, type IpcMainInvokeEvent } from "electron";
import type {
  SaveImageModelSettings,
  SaveTextModelSettings,
} from "@chengtou/contracts";
import type { TextModelSettingsStore } from "../../infra/config/text-model-settings";
import type { ImageModelSettingsStore } from "../../infra/config/image-model-settings";
import { direct } from "../../infra/ipc/context";

/** 文本与图像模型的连接配置、保存与连通性测试。 */
export function registerSettingsIpc(deps: {
  textModelSettings: TextModelSettingsStore;
  imageModelSettings: ImageModelSettingsStore;
}) {
  const { textModelSettings, imageModelSettings } = deps;
  ipcMain.handle(
    "settings.readTextModel",
    direct(() => textModelSettings.read()),
  );
  ipcMain.handle(
    "settings.saveTextModel",
    (_: IpcMainInvokeEvent, request: SaveTextModelSettings) =>
      textModelSettings.save(request),
  );
  ipcMain.handle(
    "settings.testTextModel",
    (_: IpcMainInvokeEvent, revision: string) =>
      textModelSettings.test(revision),
  );
  ipcMain.handle(
    "settings.readImageModel",
    direct(() => imageModelSettings.read()),
  );
  ipcMain.handle(
    "settings.saveImageModel",
    (_: IpcMainInvokeEvent, request: SaveImageModelSettings) =>
      imageModelSettings.save(request),
  );
  ipcMain.handle(
    "settings.testImageModel",
    (_: IpcMainInvokeEvent, revision: string) =>
      imageModelSettings.test(revision),
  );
}
