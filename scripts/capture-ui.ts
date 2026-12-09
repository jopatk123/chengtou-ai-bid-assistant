// 以演示模式启动已构建的桌面应用，按浅色、深色两套主题截取主要页面，输出到 test-results/ui-screens/。
// 用法：npm run ui:capture（会先执行演示模式构建）。
import { _electron as electron } from "@playwright/test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const OUTPUT = resolve("test-results/ui-screens");
const SIZE = { width: 1440, height: 900 };
/** `node`：截图前在左侧目录树中选中的章节标题。 */
const PAGES: { name: string; hash: string; node?: string }[] = [
  { name: "projects", hash: "#/projects" },
  { name: "workbench-analysis", hash: "#/workbench/p-streetlight/analysis" },
  { name: "workbench-import", hash: "#/workbench/p-streetlight/import" },
  {
    name: "workbench-outline",
    hash: "#/workbench/p-streetlight/outline",
    node: "故障响应与处置流程",
  },
  {
    name: "workbench-facts",
    hash: "#/workbench/p-streetlight/facts",
    node: "故障响应与处置流程",
  },
  {
    name: "workbench-writing",
    hash: "#/workbench/p-streetlight/writing",
    node: "故障响应与处置流程",
  },
  { name: "workbench-export", hash: "#/workbench/p-streetlight/export" },
  { name: "tasks", hash: "#/tasks" },
  { name: "library", hash: "#/library" },
  { name: "settings", hash: "#/settings" },
  { name: "gallery", hash: "#/gallery" },
];

await mkdir(OUTPUT, { recursive: true });
const app = await electron.launch({
  args: [
    resolve("apps/desktop"),
    `--user-data-dir=${await mkdtemp(join(tmpdir(), "ui-capture-"))}`,
  ],
  env: { ...process.env, ELECTRON_RENDERER_URL: "" },
});

try {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }, size) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height);
  }, SIZE);
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const { name, hash, node } of PAGES) {
      await page.evaluate((next) => (window.location.hash = next), hash);
      await page.waitForTimeout(500);
      if (node) {
        await page.getByRole("tree").getByText(node, { exact: true }).click();
        await page.waitForTimeout(200);
      }
      const path = join(OUTPUT, `${name}-${theme}.png`);
      await page.screenshot({ path });
      console.log(path);
    }
  }
} finally {
  await app.close();
}
