import { expect, test, _electron as electron } from "@playwright/test";
import { resolve } from "node:path";

test("桌面应用加载本地页面并正常退出", async () => {
  const app = await electron.launch({
    args: [
      resolve("apps/desktop"),
      `--user-data-dir=${test.info().outputPath("profile")}`,
    ],
    env: { ...process.env, ELECTRON_RENDERER_URL: "" },
  });
  const processHandle = app.process();
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("城投 AI 投标助理");
    await expect(page.getByRole("main")).toBeAttached();
    expect(new URL(page.url()).protocol).toBe("file:");
  } finally {
    await app.close();
  }
  expect(processHandle.exitCode).toBe(0);
});
