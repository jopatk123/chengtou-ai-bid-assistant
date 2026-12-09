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

demo("技术标可浏览六步，搜索和待办保留正确章节定位", async ({ app }) => {
  const page = await app.firstWindow();
  await page
    .getByText(/福州市城区智慧路灯运维服务项目/)
    .first()
    .click();
  const steps = page.getByRole("navigation", { name: "主流程步骤" });
  await expect(steps.getByRole("button")).toHaveCount(6);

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
    .getByText(/福州市城区智慧路灯运维服务项目/)
    .first()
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
