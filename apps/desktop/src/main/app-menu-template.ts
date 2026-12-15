import type { MenuItemConstructorOptions } from "electron";

export interface ApplicationMenuOptions {
  appName: string;
  platform: NodeJS.Platform;
}

/**
 * 应用菜单模板（中文）。Electron 不设置菜单时会挂上英文默认模板，
 * 这里按平台补齐同样的能力并统一成中文，不引入指向 electronjs.org 的帮助外链。
 */
export function applicationMenuTemplate({
  appName,
  platform,
}: ApplicationMenuOptions): MenuItemConstructorOptions[] {
  const isMac = platform === "darwin";
  return [
    ...(isMac
      ? [
          {
            label: appName,
            submenu: [
              { role: "about" as const, label: `关于${appName}` },
              { type: "separator" as const },
              { role: "hide" as const, label: `隐藏${appName}` },
              { role: "hideOthers" as const, label: "隐藏其他" },
              { role: "unhide" as const, label: "全部显示" },
              { type: "separator" as const },
              { role: "quit" as const, label: `退出${appName}` },
            ],
          },
        ]
      : []),
    {
      label: "文件",
      submenu: [
        isMac
          ? { role: "close" as const, label: "关闭窗口" }
          : { role: "quit" as const, label: "退出" },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { role: "undo" as const, label: "撤销" },
        { role: "redo" as const, label: "重做" },
        { type: "separator" as const },
        { role: "cut" as const, label: "剪切" },
        { role: "copy" as const, label: "复制" },
        { role: "paste" as const, label: "粘贴" },
        { role: "delete" as const, label: "删除" },
        { type: "separator" as const },
        { role: "selectAll" as const, label: "全选" },
      ],
    },
    {
      label: "视图",
      submenu: [
        { role: "reload" as const, label: "重新加载" },
        { role: "forceReload" as const, label: "强制重新加载" },
        { role: "toggleDevTools" as const, label: "切换开发者工具" },
        { type: "separator" as const },
        { role: "resetZoom" as const, label: "实际大小" },
        { role: "zoomIn" as const, label: "放大" },
        { role: "zoomOut" as const, label: "缩小" },
        { type: "separator" as const },
        { role: "togglefullscreen" as const, label: "切换全屏" },
      ],
    },
    {
      label: "窗口",
      submenu: isMac
        ? [
            { role: "minimize" as const, label: "最小化" },
            { role: "zoom" as const, label: "缩放" },
            { type: "separator" as const },
            { role: "front" as const, label: "前置全部窗口" },
          ]
        : [
            { role: "minimize" as const, label: "最小化" },
            { role: "close" as const, label: "关闭" },
          ],
    },
  ];
}
