import { expect, test, _electron as electron } from "@playwright/test";
import { resolve } from "node:path";

const demo = test.extend<{ app: Awaited<ReturnType<typeof electron.launch>> }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 解构依赖，即使没有依赖。
  app: async ({}, use, testInfo) => {
    const app = await electron.launch({
      args: [
        resolve("apps/desktop"),
        `--user-data-dir=${testInfo.outputPath("profile")}`,
      ],
      env: { ...process.env, ELECTRON_RENDERER_URL: "" },
    });
    try {
      await use(app);
    } finally {
      await app.close();
    }
  },
});

demo("技术标可浏览三阶段，搜索和待办保留正确章节定位", async ({ app }) => {
  const page = await app.firstWindow();
  await page
    .getByRole("row", { name: /福州市城区智慧路灯运维服务项目/ })
    .click();
  const steps = page.getByRole("navigation", { name: "主流程步骤" });
  await expect(
    steps.getByRole("button", { name: /导入招标文件/ }),
  ).toBeVisible();
  await expect(steps.getByRole("button", { name: "制作标书" })).toBeVisible();
  await expect(steps.getByRole("button", { name: /复核与导出/ })).toBeVisible();
  await expect(steps.getByRole("button", { name: /投标模板/ })).toHaveCount(0);

  const tree = page.getByRole("tree", { name: "目录树" });
  const search = page.getByPlaceholder("搜索章节");
  await search.fill("故障响应与处置流程");
  const section = tree.getByRole("treeitem", {
    name: /^3\.2 故障响应与处置流程/,
  });
  await expect(section).toBeVisible();
  await search.clear();

  await page.getByRole("tab", { name: /^待办/ }).click();
  await page
    .getByRole("listitem")
    .filter({ hasText: "故障响应与处置流程" })
    .getByRole("button", { name: /定位/ })
    .click();
  await expect(section).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("本节待复核", { exact: true })).toBeVisible();
});

demo("引用可展开参考区，重复点击会重新定位原文", async ({ app }) => {
  const page = await app.firstWindow();
  await page
    .getByRole("row", { name: /福州市城区智慧路灯运维服务项目/ })
    .click();
  const citation = page.getByRole("button", {
    name: "招标文件 · 块 135",
    exact: true,
  });
  await expect(citation).toBeVisible();

  for (let i = 0; i < 2; i++) {
    await page.getByRole("button", { name: "收起参考区" }).click();
    await expect(
      page.getByRole("button", { name: "展开参考区" }),
    ).toBeVisible();
    await citation.click();
    await expect(
      page.getByRole("button", { name: "收起参考区" }),
    ).toBeVisible();
    await expect(
      page.locator('[data-ordinal="135"].bg-accent-soft'),
    ).toBeInViewport();
    await page.getByPlaceholder("按关键词搜索原文").fill("不会匹配的内容");
  }
});

demo("任务详情随筛选变化，无匹配时隐藏旧日志", async ({ app }) => {
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(1180, 720);
  });
  await page.getByRole("button", { name: "任务中心" }).click();
  await page.getByRole("button", { name: /批量写作/ }).press("Enter");
  const detail = page.getByRole("complementary");
  await expect(detail.getByRole("heading", { name: /批量写作/ })).toBeVisible();
  await page.getByRole("radio", { name: /^失败/ }).click();
  await expect(
    detail.getByRole("heading", { name: /数据监测与能耗分析/ }),
  ).toBeVisible();
  await page.getByPlaceholder("搜索任务或项目").fill("不会匹配的任务");
  await expect(page.getByText("没有符合条件的任务。")).toBeVisible();
  await expect(detail).toHaveCount(0);
});
