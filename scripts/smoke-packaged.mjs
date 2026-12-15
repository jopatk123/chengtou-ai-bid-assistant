import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { _electron as electron } from "@playwright/test";

/**
 * 打包后的冒烟验证（架构 §15.3 的本地部分）。
 *
 * 覆盖三件只在安装包里才会暴露的事：应用能起、助手二进制随包分发并用包内路径运行、
 * 打包态仍能导入 PDF 与 XLSX（pdfjs 的 worker 解析在 asar 里和开发态不同）。
 *
 * 用法：`npm run package:mac` 或 `npm run package:win` 之后 `node scripts/smoke-packaged.mjs`
 */

// 打包产物按平台分支：mac 是 .app 包；Windows 既支持安装包旁的 win-unpacked，
// 也支持 BID_RELEASE_DIR 直接指向绿色版目录（可执行文件就在目录根）。
// 旧产物被外部进程占用、另打了新目录时可用 BID_RELEASE_DIR 指定。
const releaseDir = resolve(process.env.BID_RELEASE_DIR ?? "release");
const winBinary = existsSync(join(releaseDir, "城投 AI 投标助理.exe"))
  ? join(releaseDir, "城投 AI 投标助理.exe")
  : join(releaseDir, "win-unpacked/城投 AI 投标助理.exe");
const binary =
  process.platform === "darwin"
    ? join(
        releaseDir,
        "mac-arm64/城投 AI 投标助理.app/Contents/MacOS/城投 AI 投标助理",
      )
    : winBinary;
if (!existsSync(binary))
  throw new Error(
    `找不到打包产物：${binary}（先运行 npm run package:${process.platform === "darwin" ? "mac" : "win"}）`,
  );

/* eslint-disable no-undef -- page.evaluate 里的 window 属于渲染进程上下文。 */
const profile = mkdtempSync(join(tmpdir(), "bid-profile-"));
const electronApp = await electron.launch({
  executablePath: binary,
  cwd: profile,
  args: [`--user-data-dir=${profile}`],
});
try {
  const page = await electronApp.firstWindow();
  await page.waitForSelector("text=城投 AI 投标助理", { timeout: 30_000 });
  // 菜单栏应是中文，而不是 Electron 的英文默认模板。
  const menuLabels = await electronApp.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.items.map((item) => item.label),
  );
  if (!menuLabels?.includes("文件"))
    throw new Error(`应用菜单不是中文：${menuLabels?.join(" / ")}`);
  const result = await page.evaluate(async () => {
    const project = await window.projects.create("打包冒烟");
    await window.projects.open(project.id);
    const ping = await window.projects.pingOpenXml(project.id);
    if (
      ping.protocol !== 1 ||
      !ping.runtime.includes(".NET") ||
      !ping.workspace.endsWith(project.id)
    )
      throw new Error("随包助手未返回当前项目的有效响应");
    return { id: project.id, name: project.name, version: ping.version };
  });
  process.stdout.write(
    `应用可启动并新建项目：${result.name}，随包助手 v${result.version} 响应正常\n`,
  );
  for (const file of ["tender-text.pdf", "tender.xlsx"]) {
    await electronApp.evaluate(
      ({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [path],
        });
      },
      resolve("resources/fixtures", file),
    );
    const outcome = await page.evaluate(async (id) => {
      const imported = await window.projects.importSource(id);
      const sources = await window.projects.sources(id);
      return { imported, sources };
    }, result.id);
    const state = outcome.imported.files[0];
    const source = outcome.sources.at(-1);
    if (state?.result !== "imported" || source?.status !== "converted")
      throw new Error(
        `${file} 未转换成功：${JSON.stringify(state)} / ${JSON.stringify(source)}`,
      );
    process.stdout.write(
      `${file} → ${source.kind}，${source.blocks.length} 块${source.error ? `，错误：${source.error}` : ""}\n`,
    );
  }
} finally {
  await electronApp.close();
  rmSync(profile, { recursive: true, force: true });
}
process.stdout.write("打包冒烟通过\n");
