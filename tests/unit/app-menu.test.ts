import { describe, expect, it, vi } from "vitest";
import type { MenuItemConstructorOptions } from "electron";
import { applicationMenuTemplate } from "../../apps/desktop/src/main/modules/settings/app-menu-template";

const APP_NAME = "城投 AI 投标助理";

const menuMock = vi.hoisted(() => ({
  buildFromTemplate: vi.fn(
    (template: MenuItemConstructorOptions[]) => template,
  ),
  setApplicationMenu: vi.fn(),
}));

vi.mock("electron", () => ({
  app: { name: "城投 AI 投标助理" },
  Menu: menuMock,
}));

import { installApplicationMenu } from "../../apps/desktop/src/main/modules/settings/app-menu";

function labelsOf(items: MenuItemConstructorOptions[]): string[] {
  return items.flatMap((item) => [
    ...(item.type === "separator" || !item.label ? [] : [item.label]),
    ...(Array.isArray(item.submenu)
      ? labelsOf(item.submenu as MenuItemConstructorOptions[])
      : []),
  ]);
}

describe("应用菜单", () => {
  it("Windows 上顶层菜单与子项全部为中文", () => {
    const template = applicationMenuTemplate({
      appName: APP_NAME,
      platform: "win32",
    });
    expect(template.map((item) => item.label)).toEqual([
      "文件",
      "编辑",
      "视图",
      "窗口",
    ]);
    for (const label of labelsOf(template))
      expect(label, label).toMatch(/[\u4e00-\u9fff]/);
  });

  it("macOS 第一项是应用菜单，保留系统应用项", () => {
    const template = applicationMenuTemplate({
      appName: APP_NAME,
      platform: "darwin",
    });
    expect(template.map((item) => item.label)).toEqual([
      APP_NAME,
      "文件",
      "编辑",
      "视图",
      "窗口",
    ]);
    const labels = labelsOf(template);
    expect(labels).toContain(`关于${APP_NAME}`);
    expect(labels).toContain("前置全部窗口");
    for (const label of labels) expect(label, label).toMatch(/[\u4e00-\u9fff]/);
  });

  it("安装时把模板交给 Menu.setApplicationMenu", () => {
    installApplicationMenu();
    expect(menuMock.buildFromTemplate).toHaveBeenCalledTimes(1);
    expect(menuMock.setApplicationMenu).toHaveBeenCalledWith(expect.any(Array));
  });
});
