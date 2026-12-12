import {
  MAX_FIGURE_PIXELS,
  MAX_FIGURE_SOURCE_LENGTH,
  type MermaidRenderResult,
} from "@chengtou/contracts";
import {
  app,
  BrowserWindow,
  session,
  type Session,
  type WebContents,
} from "electron";
import { join } from "node:path";

/** 渲染页所在的会话分区：不与主窗口共用会话，渲染页发出的请求一律拦截。 */
const PARTITION = "figure-render";
const RENDER_TIMEOUT_MS = 15_000;

let window: BrowserWindow | null = null;
let hardened: Session | null = null;
/** 同一窗口一次只渲染一张：后一张排在前一张结束之后。 */
let queue: Promise<unknown> = Promise.resolve();

function devServerOrigin(): string | null {
  const url = process.env.ELECTRON_RENDERER_URL;
  if (!url) return null;
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** 渲染页只允许读本地文件；开发时放行本地开发服务器，其余请求全部取消。 */
function hardenedSession(): Session {
  const partition = session.fromPartition(PARTITION);
  if (hardened === partition) return partition;
  const devOrigin = app.isPackaged ? null : devServerOrigin();
  partition.webRequest.onBeforeRequest(
    { urls: ["<all_urls>"] },
    (details, callback) => {
      const { url } = details;
      const allowed =
        url.startsWith("file:") ||
        url.startsWith("devtools:") ||
        (devOrigin !== null && url.startsWith(`${devOrigin}/`));
      callback({ cancel: !allowed });
    },
  );
  partition.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
  hardened = partition;
  return partition;
}

function discard(target: BrowserWindow) {
  if (window === target) window = null;
  if (!target.isDestroyed()) target.destroy();
}

async function ensureWindow(): Promise<BrowserWindow> {
  if (window && !window.isDestroyed()) return window;
  hardenedSession();
  const created = new BrowserWindow({
    show: false,
    width: 680,
    height: 480,
    backgroundColor: "#ffffff",
    enableLargerThanScreen: true,
    webPreferences: {
      partition: PARTITION,
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window = created;
  created.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  created.webContents.on("will-navigate", (event) => event.preventDefault());
  created.webContents.on("render-process-gone", () => {
    if (window === created) window = null;
  });
  try {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (!app.isPackaged && devUrl)
      await created.loadURL(new URL("figure/index.html", devUrl).toString());
    else
      await created.loadFile(join(__dirname, "../renderer/figure/index.html"));
  } catch (error) {
    discard(created);
    throw error;
  }
  return created;
}

function within<T>(work: Promise<T>, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(message)),
      RENDER_TIMEOUT_MS,
    );
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function isRenderResult(value: unknown): value is MermaidRenderResult {
  if (typeof value !== "object" || value === null || !("ok" in value))
    return false;
  const { ok } = value as { ok: unknown };
  if (ok === false)
    return typeof (value as { error?: unknown }).error === "string";
  if (ok !== true) return false;
  const { width, height } = value as { width?: unknown; height?: unknown };
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    (width as number) > 0 &&
    (height as number) > 0
  );
}

function execute(contents: WebContents, code: string): Promise<unknown> {
  return within(contents.executeJavaScript(code, true), "配图渲染超时。");
}

async function render(source: string): Promise<Uint8Array> {
  const target = await ensureWindow();
  const { webContents } = target;
  let result: unknown;
  try {
    result = await execute(
      webContents,
      `window.__renderMermaid(${JSON.stringify(source)})`,
    );
  } catch (error) {
    // 超时或页面异常时窗口不能再用，下次调用重建。
    discard(target);
    throw error;
  }
  if (!isRenderResult(result)) {
    discard(target);
    throw new Error("渲染页没有返回有效结果。");
  }
  // 源码有误是这份配图的问题，不影响窗口。
  if (!result.ok) throw new Error(result.error);
  if (result.width > MAX_FIGURE_PIXELS || result.height > MAX_FIGURE_PIXELS)
    throw new Error("配图超出像素上限，无法渲染。");
  const sized = result;
  try {
    target.setContentSize(sized.width, sized.height);
    await execute(webContents, "window.__figurePainted()");
    const image = await within(webContents.capturePage(), "配图截图超时。");
    const size = image.getSize();
    if (
      image.isEmpty() ||
      Math.abs(size.width - sized.width) > 2 ||
      Math.abs(size.height - sized.height) > 2
    )
      throw new Error("截图尺寸与渲染结果不符。");
    return image.toPNG();
  } catch (error) {
    discard(target);
    throw error;
  }
}

/** 把一份 Mermaid 源码渲染成 PNG 字节（架构 §11.4）。失败时抛出可读的原因。 */
export function renderMermaid(source: string): Promise<Uint8Array> {
  if (source.length > MAX_FIGURE_SOURCE_LENGTH)
    return Promise.reject(new Error("配图提示词过长，无法渲染。"));
  const run = queue.then(() => render(source));
  queue = run.catch(() => undefined);
  return run;
}

/** 关掉隐藏的渲染窗口；主窗口关闭后调用，避免它拖住应用退出。 */
export function closeMermaidRenderer() {
  if (window) discard(window);
}
