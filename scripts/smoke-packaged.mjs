import { execFileSync } from "node:child_process";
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
 * 用法：`npm run package:mac` 之后 `node scripts/smoke-packaged.mjs`
 */

const app = resolve("release/mac-arm64/城投 AI 投标助理.app");
const binary = join(app, "Contents/MacOS/城投 AI 投标助理");
if (!existsSync(binary)) throw new Error(`找不到打包产物：${binary}`);

const helper = ["darwin-arm64", "darwin-x64"].map((target) =>
  join(app, "Contents/Resources/openxml-tools", target, "openxml-helper"),
);
const helperPath = helper.find((path) => existsSync(path));
if (!helperPath) throw new Error("安装包里没有助手二进制");
process.stdout.write(`助手：${helperPath}\n`);

const workspace = mkdtempSync(join(tmpdir(), "openxml-smoke-"));
execFileSync(helperPath, ["--workspace", workspace], {
  input: '{"v":1,"type":"run","job":"none"}\n',
  encoding: "utf8",
});
process.stdout.write("助手能启动并完成一次协议往返\n");

/* eslint-disable no-undef -- page.evaluate 里的 window 属于渲染进程上下文。 */
const profile = mkdtempSync(join(tmpdir(), "bid-profile-"));
const electronApp = await electron.launch({
  executablePath: binary,
  args: [`--user-data-dir=${profile}`],
});
try {
  const page = await electronApp.firstWindow();
  await page.waitForSelector("text=城投 AI 投标助理", { timeout: 30_000 });
  const result = await page.evaluate(async () => {
    const project = await window.projects.create("打包冒烟");
    return { id: project.id, name: project.name };
  });
  process.stdout.write(`应用可启动并新建项目：${result.name}\n`);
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
  rmSync(workspace, { recursive: true, force: true });
}
process.stdout.write("打包冒烟通过\n");
