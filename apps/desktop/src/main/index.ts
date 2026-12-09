import { ProjectStore } from "./projects";
import { app, BrowserWindow, ipcMain, nativeTheme } from "electron";
import { join } from "node:path";

const WINDOW_BACKGROUND = { light: "#f2f4f5", dark: "#0f1417" } as const;

async function openWindow() {
  const isMac = process.platform === "darwin";
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    title: "城投 AI 投标助理",
    backgroundColor: nativeTheme.shouldUseDarkColors
      ? WINDOW_BACKGROUND.dark
      : WINDOW_BACKGROUND.light,
    ...(isMac && {
      titleBarStyle: "hiddenInset" as const,
      trafficLightPosition: { x: 16, y: 16 },
    }),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.once("ready-to-show", () => window.show());
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devUrl) {
    await window.loadURL(devUrl);
  } else {
    await window.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

app.whenReady().then(async () => {
  const projects = new ProjectStore(join(app.getPath("userData"), "projects"));
  ipcMain.handle("project.list", () => projects.list());
  ipcMain.handle("project.open", (_, id: string) => projects.open(id));
  ipcMain.handle("project.create", (_, name: string) => projects.create(name));
  await openWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) void openWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
