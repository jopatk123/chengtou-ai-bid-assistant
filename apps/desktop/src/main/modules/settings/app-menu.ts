import { app, Menu } from "electron";
import { applicationMenuTemplate } from "./app-menu-template";

/** 主窗口显示前安装中文应用菜单，替换 Electron 自带的英文默认模板。 */
export function installApplicationMenu(): void {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      applicationMenuTemplate({
        appName: app.name,
        platform: process.platform,
      }),
    ),
  );
}
