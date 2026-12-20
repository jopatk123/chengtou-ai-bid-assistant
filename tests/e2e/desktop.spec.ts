import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
} from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import mammoth from "mammoth";
import JSZip from "jszip";
import {
  expect,
  test,
  _electron as electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import type {} from "../../apps/desktop/src/renderer/projects";
import { dirname, join, resolve } from "node:path";

function responseGate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function launch(): Promise<ElectronApplication> {
  return electron.launch({
    args: [
      resolve("apps/desktop"),
      `--user-data-dir=${test.info().outputPath("profile")}`,
    ],
    env: { ...process.env, ELECTRON_RENDERER_URL: "" },
  });
}

/** 重启后会回到上次位置，需要从列表进入时先回项目列表。 */
/** 事实表里的输入框取值；多个同名输入框时按顺序读出。 */
async function fieldValues(scope: Locator, label: string): Promise<string[]> {
  return scope
    .getByLabel(label)
    .evaluateAll((elements) =>
      elements.map((element) => (element as HTMLInputElement).value),
    );
}

async function openProjectList(page: Page) {
  await page
    .getByRole("navigation", { name: "主导航" })
    .getByRole("button", { name: "投标项目" })
    .click();
}

test("桌面应用加载本地页面并正常退出", async () => {
  const app = await launch();
  const processHandle = app.process();
  try {
    const page = await app.firstWindow();
    await expect(page).toHaveTitle("城投 AI 投标助理");
    // 应用菜单必须是中文：Electron 不设置菜单时会挂英文默认模板。
    const menuLabels = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()?.items.map((item) => item.label),
    );
    expect(menuLabels).toEqual(
      process.platform === "darwin"
        ? ["城投 AI 投标助理", "文件", "编辑", "视图", "窗口"]
        : ["文件", "编辑", "视图", "窗口"],
    );
    await expect(page.getByRole("main")).toBeAttached();
    await expect(
      page.locator('meta[http-equiv="Content-Security-Policy"]'),
    ).toHaveAttribute("content", /script-src 'self'/);
    expect(new URL(page.url()).protocol).toBe("file:");
  } finally {
    await app.close();
  }
  expect(processHandle.exitCode).toBe(0);
});

test("正式构建的外壳：空项目列表、未开放入口明确不可用", async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    const nav = page.getByRole("navigation", { name: "主导航" });

    await expect(page.getByText("还没有投标项目")).toBeVisible();
    await expect(nav.getByRole("button", { name: "设计规范" })).toHaveCount(0);

    await page.getByRole("button", { name: "新建项目" }).first().click();
    const dialog = page.getByRole("dialog", { name: "新建投标项目" });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "创建项目" }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");

    await nav.getByRole("button", { name: "资料库" }).click();
    await expect(page.getByText("还没有企业信息")).toBeVisible();
    await page.getByRole("tab", { name: /知识库/ }).click();
    await expect(
      page.getByRole("button", { name: "导入知识库文档" }),
    ).toBeEnabled();
    await expect(page.getByText("还没有知识文档")).toBeVisible();
    await page.getByRole("tab", { name: /资质证书/ }).click();
    await expect(page.getByText("还没有资质证书")).toBeVisible();
    expect(new URL(page.url()).hash).toBe("#/library");

    await nav.getByRole("button", { name: "任务中心" }).click();
    await expect(page.getByText("还没有后台任务")).toBeVisible();

    await nav.getByRole("button", { name: "设置" }).click();
    await expect(page.getByRole("heading", { name: "文本模型" })).toBeVisible();
    await expect(page.getByRole("button", { name: "测试连接" })).toBeDisabled();
    await page
      .getByRole("radiogroup", { name: "主题" })
      .getByRole("radio", { name: "深色" })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  } finally {
    await app.close();
  }
});

test("保存文本模型并从正式桌面入口测试连接，重开后密钥仍隐藏", async () => {
  const gate = responseGate();
  const requests: { path?: string; auth?: string; body: string }[] = [];
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(Buffer.from(part));
    requests.push({
      path: request.url,
      auth: request.headers.authorization,
      body: Buffer.concat(parts).toString("utf8"),
    });
    response.writeHead(200, { "content-type": "text/event-stream" });
    const send = (choice: object) =>
      response.write("data: " + JSON.stringify({ choices: [choice] }) + "\n\n");
    send({ delta: { content: '{"status":"ok"' } });
    await gate.promise;
    send({ delta: { content: "}" }, finish_reason: "stop" });
    response.end("data: [DONE]\n\n");
  });
  server.listen({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");

  let app: ElectronApplication | undefined;
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("模型测试服务未启动");
    app = await launch();
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "设置" }).click();
    const textModel = page.getByRole("region", { name: "文本模型" });
    const baseUrl = `http://127.0.0.1:${address.port}/v1`;
    await textModel.getByLabel("Base URL").fill(baseUrl);
    await textModel.getByLabel("模型名").fill("test-model");
    await textModel.getByLabel("API Key").fill("e2e-key");
    await textModel.getByRole("button", { name: "保存配置" }).click();
    await expect(textModel.getByLabel("API Key")).toHaveValue("");
    await textModel.getByRole("button", { name: "测试连接" }).click();
    const preview = page.getByRole("complementary", {
      name: "测试文本模型实时输出",
    });
    await expect(preview).toContainText('"status":"ok"');
    gate.resolve();
    await expect(preview).toBeHidden();
    await expect(
      textModel.getByRole("status").filter({ hasText: "连接正常" }),
    ).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      path: "/v1/chat/completions",
      auth: "Bearer e2e-key",
    });
    expect(JSON.parse(requests[0].body)).toMatchObject({
      model: "test-model",
      messages: [{ role: "user", content: expect.stringContaining("JSON") }],
    });

    await app.close();
    app = await launch();
    const reopened = await app.firstWindow();
    await reopened.getByRole("button", { name: "设置" }).click();
    const reopenedTextModel = reopened.getByRole("region", {
      name: "文本模型",
    });
    await expect(reopenedTextModel.getByLabel("Base URL")).toHaveValue(baseUrl);
    await expect(reopenedTextModel.getByLabel("API Key")).toHaveValue("");
    const settings = await reopened.evaluate(() =>
      window.settings.readTextModel(),
    );
    expect(settings).toMatchObject({
      status: "ready",
      model: { model: "test-model" },
    });
    expect(JSON.stringify(settings)).not.toContain("e2e-key");
  } finally {
    gate.resolve();
    await app?.close();
    server.closeAllConnections();
    server.close();
  }
});

test("保存图像模型并从正式桌面入口测试生图，重开后密钥仍隐藏", async () => {
  const download = responseGate();
  const requests: { path?: string; auth?: string; body: string }[] = [];
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(Buffer.from(part));
    if (request.url === "/image.png") {
      await download.promise;
      // 只含识别所需签名和 IHDR 的 PNG。
      const image = Buffer.alloc(24);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(image);
      image.write("IHDR", 12, "ascii");
      image.writeUInt32BE(1080, 16);
      image.writeUInt32BE(1920, 20);
      response.writeHead(200, { "content-type": "image/png" });
      response.end(image);
      return;
    }
    requests.push({
      path: request.url,
      auth: request.headers.authorization,
      body: Buffer.concat(parts).toString("utf8"),
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("图像模型测试服务未启动");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        data: [{ url: `http://127.0.0.1:${address.port}/image.png` }],
      }),
    );
  });
  server.listen({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");

  let app: ElectronApplication | undefined;
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("图像模型测试服务未启动");
    app = await launch();
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "设置" }).click();
    const imageModel = page.getByRole("region", { name: "图像模型" });
    const baseUrl = `http://127.0.0.1:${address.port}/v1`;
    await expect(
      imageModel.getByRole("button", { name: "测试生图" }),
    ).toBeDisabled();
    await imageModel.getByLabel("Base URL").fill(baseUrl);
    await imageModel.getByLabel("模型名").fill("test-image-model");
    await imageModel.getByLabel("API Key").fill("e2e-image-key");
    await imageModel.getByLabel("默认比例").selectOption("tall");
    await imageModel.getByLabel("并发").selectOption("3");
    await imageModel.getByRole("button", { name: "保存配置" }).click();
    await expect(imageModel.getByLabel("API Key")).toHaveValue("");
    await imageModel.getByRole("button", { name: "测试生图" }).click();
    const activity = page.getByRole("complementary", {
      name: "测试生图实时输出",
    });
    await expect(activity).toContainText("正在下载图片");
    await expect(activity).toContainText("1080x1920");
    download.resolve();
    await expect(activity).toBeHidden();
    await expect(
      imageModel
        .getByRole("status")
        .filter({ hasText: "生成 1080×1920 的 PNG（24 字节）" }),
    ).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      path: "/v1/images/generations",
      auth: "Bearer e2e-image-key",
    });
    expect(JSON.parse(requests[0].body)).toMatchObject({
      model: "test-image-model",
      size: "1080x1920",
      n: 1,
      response_format: "url",
      watermark: false,
    });

    await app.close();
    app = await launch();
    const reopened = await app.firstWindow();
    await reopened.getByRole("button", { name: "设置" }).click();
    const reopenedImageModel = reopened.getByRole("region", {
      name: "图像模型",
    });
    await expect(reopenedImageModel.getByLabel("Base URL")).toHaveValue(
      baseUrl,
    );
    await expect(reopenedImageModel.getByLabel("默认比例")).toHaveValue("tall");
    await expect(reopenedImageModel.getByLabel("API Key")).toHaveValue("");
    const settings = await reopened.evaluate(() =>
      window.settings.readImageModel(),
    );
    expect(settings).toMatchObject({
      status: "ready",
      model: {
        model: "test-image-model",
        defaultSize: "tall",
        concurrency: 3,
      },
    });
    expect(JSON.stringify(settings)).not.toContain("e2e-image-key");
  } finally {
    await app?.close();
    server.closeAllConnections();
    download.resolve();
    server.close();
  }
});

test("损坏的项目链接重新加载后仍能进入项目列表", async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.evaluate(() => (window.location.hash = "#/workbench/%E0%A4%A"));
    await page.reload();
    await expect(page.getByText("还没有投标项目")).toBeVisible();
  } finally {
    await app.close();
  }
});

test("重启后回到上次的工作台位置", async () => {
  const name = "位置恢复测试";
  const app = await launch();
  let position: string;
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill(name);
    await dialog.getByRole("button", { name: "创建项目" }).click();
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /目录/ })
      .click();
    position = page.url();
    expect(position).toContain("/outline");
  } finally {
    await app.close();
  }
  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await expect(page).toHaveURL(position);
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "主流程步骤" })
        .getByRole("button", { name: /目录/ }),
    ).toHaveAttribute("aria-current", "step");
  } finally {
    await reopened.close();
  }
});

test("创建技术标、导入 DOCX 并去重，重启后从同一工作台读取原件记录", async () => {
  const name = "市政照明测试项目";
  const app = await launch();
  let workbenchUrl: string;
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByRole("textbox", { name: "项目名称" })
      .fill("  " + name + "  ");
    await dialog.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    workbenchUrl = page.url();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, resolve("resources/fixtures/tender.docx"));
    const add = page.getByRole("button", { name: "添加文件" });
    await add.click();
    const source = page.getByRole("row").filter({ hasText: "tender.docx" });
    await expect(source.getByText("已转换")).toBeVisible();
    await add.click();
    await expect(page.getByText("1 份内容重复，未重复保存")).toBeVisible();
    await expect(source).toHaveCount(1);
    const flow = page.getByRole("navigation", { name: "主流程步骤" });
    await expect(
      flow.getByRole("button", { name: /导入招标文件/ }),
    ).toBeVisible();
    await expect(flow.getByRole("button", { name: "制作标书" })).toBeVisible();
    await expect(
      flow.getByRole("button", { name: /复核与导出/ }),
    ).toBeVisible();
    await expect(flow.getByRole("button", { name: /投标模板/ })).toHaveCount(0);
  } finally {
    await app.close();
  }
  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await openProjectList(page);
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await row.click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    expect(page.url()).toBe(workbenchUrl);
    await expect(page.locator('[data-ordinal="0"]')).toContainText("巡检要求");
    await expect(page.locator('[data-ordinal="1"]')).toContainText(
      "每日完成一次巡检。",
    );
    await expect(
      page
        .locator('[data-ordinal="2"]')
        .getByRole("cell", { name: "主机|备用" }),
    ).toBeVisible();
    await expect(page.locator('[data-ordinal="3"]')).toContainText(
      "完成后提交记录。",
    );
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: "tender.docx" })
        .getByText("已转换"),
    ).toBeVisible();
  } finally {
    await reopened.close();
  }
});

test("多选导入遇到扫描件时可取消移除或确认移除，再确认其余文件", async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog");
    await create
      .getByRole("textbox", { name: "项目名称" })
      .fill("移除失败文件");
    await create.getByRole("button", { name: "创建项目" }).click();
    await app.evaluate(
      ({ dialog }, filePaths) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
        let response = 0;
        dialog.showMessageBox = async () => ({
          response: response++,
          checkboxChecked: false,
        });
      },
      ["scanned.pdf", "tender.xlsx"].map((file) =>
        resolve("resources/fixtures", file),
      ),
    );
    await page.getByRole("button", { name: "添加文件" }).click();
    const remove = page.getByRole("button", { name: "移除scanned.pdf" });
    await expect(
      page.getByRole("row").filter({ hasText: "tender.xlsx" }),
    ).toContainText("已转换");
    await remove.click();
    await expect(remove).toBeVisible();
    await remove.click();
    await expect(remove).toHaveCount(0);
    await page.getByRole("button", { name: "确认并开始本地解析" }).click();
    await expect(
      page.getByRole("heading", { name: "招标解析", exact: true }),
    ).toBeVisible();
  } finally {
    await app.close();
  }
});

async function prepareFirstLot(
  app: ElectronApplication,
  page: Page,
  file: string,
) {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [path],
    });
  }, file);
  return page.evaluate(async () => {
    const api = window.projects;
    const { id } = await api.create("手工建章测试");
    await api.importSource(id);
    const scope = await api.scopes(id);
    await api.confirmScope(id, scope.revision, scope.candidates[0].id);
    const scopeVersion = await api.confirmRange(
      id,
      (await api.previewRange(id)).token,
    );
    await api.runProjectInfo(id, scopeVersion);
    await api.runProjectOverview(id, scopeVersion);
    await api.runPurchaser(id, scopeVersion);
    await api.runDelivery(id, scopeVersion);
    await api.runResponseRequirements(id, scopeVersion);
    await api.runTechnicalScores(id, scopeVersion);
    await api.confirmAnalysis(id, {
      scopeVersion,
      versions: {
        projectInfo: 1,
        projectOverview: 1,
        partAInfo: 1,
        techRequirements: 1,
        deliveryAndServiceRequirements: 1,
        responseFileRequirements: 1,
      },
    });
    return id;
  });
}

test("智能解析按原文采纳后重开确认，普通条款归档且仅提醒重要风险", async () => {
  const app = await launch();
  const gate = responseGate();
  let received = 0;
  const server = createServer(async (req, res) => {
    received++;
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) body += chunk;
    const input = JSON.parse(JSON.parse(body).messages[1].content);
    const line = input.data.find((e: { text: string }) =>
      e.text.includes("每周巡检主机"),
    );
    const findings = line
      ? [
          {
            id: line.id,
            label: "巡检范围",
            group: "项目概述",
            quote: "每周巡检主机。",
            action: "编制巡检周计划",
          },
          {
            id: line.id,
            label: "巡检频次",
            group: "采购需求",
            quote: "每周巡检主机。",
            action: "核对巡检频次",
          },
          {
            id: line.id,
            label: "巡检要求",
            group: "强制要求",
            quote: "每周巡检主机。",
            action: "明确巡检周期",
          },
        ]
      : [];
    const content = JSON.stringify({ findings });
    if (!JSON.parse(body).stream || !line) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [{ finish_reason: "stop", message: { content } }],
        }),
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const push = (text: string, finish: string | null = null) =>
      res.write(
        "data: " +
          JSON.stringify({
            choices: [{ delta: { content: text }, finish_reason: finish }],
          }) +
          "\n\n",
      );
    const split = content.indexOf("编制巡检周计划");
    push(content.slice(0, split));
    await gate.promise;
    push(content.slice(split), "stop");
    res.end("data: [DONE]\n\n");
  });
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("模型测试服务未启动");
    const page = await app.firstWindow();
    const id = await prepareFirstLot(
      app,
      page,
      resolve("resources/fixtures/lot-scores.docx"),
    );
    await page.evaluate(async (baseUrl) => {
      const config = await window.settings.readTextModel();
      if (config.status !== "empty") throw new Error("模型配置应为空");
      await window.settings.saveTextModel({
        expectedRevision: config.revision,
        model: {
          baseUrl,
          model: "analysis-test",
          jsonMode: true,
          timeoutMs: 5000,
        },
        apiKey: "fixture-key",
      });
    }, `http://127.0.0.1:${address.port}/v1`);
    await page.reload();
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: "手工建章测试" }).click();
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /招标解析/ })
      .click();

    await page.getByRole("button", { name: "开始智能解析" }).click();
    const preview = page.getByRole("complementary", {
      name: "智能解析实时输出",
    });
    await expect(preview).toContainText("巡检范围");
    await preview.getByRole("button", { name: "收起实时输出" }).click();
    await expect(preview).not.toContainText("巡检范围");
    await preview.getByRole("button", { name: "展开实时输出" }).click();
    await preview.getByRole("button", { name: "查看原始输出" }).click();
    await expect(preview).toContainText('"findings"');
    gate.resolve();
    await expect(preview).toBeHidden();
    await expect(page.getByRole("button", { name: "标记已读" })).toBeVisible();
    await expect(page.getByText(/核对巡检频次/)).toHaveCount(0);
    await page.getByRole("button", { name: "查看自动补入 1 条" }).click();
    await expect(page.getByText(/核对巡检频次/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^(已核对|不适用)$/ }),
    ).toHaveCount(0);
    await expect(page.getByText(/编制巡检周计划/)).toBeVisible();
    const passages = page.getByRole("list", { name: "项目概述原文" });
    await expect(passages).toContainText("每周巡检主机。");
    await page.getByRole("button", { name: "撤销补入" }).click();
    await expect(passages).not.toContainText("每周巡检主机。");
    await page.getByRole("button", { name: "忽略", exact: true }).click();
    await expect(page.getByText("已忽略", { exact: true })).toBeVisible();
    await expect(passages).not.toContainText("每周巡检主机。");
    await page.getByRole("button", { name: "恢复提醒" }).click();
    await page.getByRole("button", { name: "采纳并追加原文" }).click();
    await expect(page.getByText("已采纳", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "确认并进入目录编制" }),
    ).toBeEnabled();
    const result = await page.evaluate(async (id) => {
      const overview = await window.projects.projectOverview(id);
      const state = await window.projects.tenderState(
        id,
        overview.lockedVersion!,
      );
      return {
        texts: overview.result?.clauses.map((c) => c.text),
        status: state.report?.findings.find((f) => f.group === "项目概述")
          ?.status,
      };
    }, id);
    expect(result).toEqual({
      texts: ["本标段承担设备巡检。", "每周巡检主机。"],
      status: "已采纳",
    });
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /复核与导出/ })
      .click();
    await expect(page.getByText(/尚有 1 条风险/)).toBeVisible();
    await page.getByRole("button", { name: "返回招标解析核对" }).click();
    await page.getByRole("button", { name: "标记已读" }).click();
    await expect(page.getByText(/暂无需要关注的条款/)).toBeVisible();
    await page.getByRole("checkbox", { name: /显示全部/ }).check();
    await page.getByRole("button", { name: "恢复提醒" }).click();
    await page.getByRole("button", { name: "标记已读" }).click();
    await expect(page.getByText("已读", { exact: true })).toBeVisible();

    // 新项目从导入页直接启动，刷新报告不能重复发送。
    await page.evaluate(async () => {
      const project = await window.projects.create("导入直达解析");
      await window.projects.importSource(project.id);
    });
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: "导入直达解析" }).click();
    await page.getByRole("radio", { name: /第一标段/ }).check();
    await page.getByRole("button", { name: "确认并开始智能解析" }).click();
    await expect(
      page.getByRole("button", { name: "查看自动补入 1 条" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "确认并进入目录编制" }),
    ).toBeEnabled();
    const contents = page.getByRole("navigation", { name: "报告目录" });
    await contents.getByRole("button", { name: /技术评分要求/ }).click();
    await expect(
      page.getByRole("table", { name: "解析评分项" }),
    ).toBeInViewport();
    await contents.getByRole("button", { name: /AI 检查报告/ }).click();
    await expect(
      page.getByRole("heading", { name: "AI 检查报告" }),
    ).toBeInViewport();
    const count = received;
    await page.reload();
    await expect(
      page.getByRole("button", { name: "查看自动补入 1 条" }),
    ).toBeVisible();
    expect(received).toBe(count);
  } finally {
    gate.resolve();
    server.close();
    await app.close();
  }
});
for (const direct of [true, false])
  test(
    direct
      ? "AI 目录预览后直接确认并补齐遗漏评分"
      : "AI 目录先预览再采纳，映射随草稿保存且不代替确认",
    async () => {
      const app = await launch();
      let refine = false;
      const server = createServer((req, res) => {
        req.resume();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({
                    chapters: [
                      {
                        candidate: refine ? "T1" : null,
                        title: "设备巡检方案",
                        reason: "响应巡检频次",
                        sections: [
                          {
                            title: refine ? "夜间巡检安排" : "巡检安排",
                            focus: "说明频次和排班",
                            scores: ["S1"],
                            children: [],
                          },
                        ],
                        scores: ["S1"],
                      },
                    ],
                  }),
                },
              },
            ],
          }),
        );
      });
      try {
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string")
          throw new Error("模型测试服务未启动");
        const page = await app.firstWindow();
        const id = await prepareFirstLot(
          app,
          page,
          resolve("resources/fixtures/lot-scores.docx"),
        );
        await page.evaluate(async (baseUrl) => {
          const config = await window.settings.readTextModel();
          if (config.status !== "empty") throw new Error("模型配置应为空");
          await window.settings.saveTextModel({
            expectedRevision: config.revision,
            model: {
              baseUrl,
              model: "outline-test",
              jsonMode: true,
              timeoutMs: 5000,
            },
            apiKey: "fixture-key",
          });
        }, `http://127.0.0.1:${address.port}/v1`);
        await page.reload();
        await openProjectList(page);
        await page.getByRole("row").filter({ hasText: "手工建章测试" }).click();
        if (direct) {
          await page
            .getByRole("button", { name: "自动起草", exact: true })
            .click();
          const consent = page.getByRole("dialog", {
            name: "授权自动起草技术正文",
          });
          await expect(consent).toContainText("outline-test");
          await consent.getByRole("button", { name: "返回核对" }).click();
          await expect(consent).toHaveCount(0);
          expect(
            await page.evaluate(
              (id) => window.projects.readOutlineDraft(id),
              id,
            ),
          ).toBeNull();
        }
        await page
          .getByRole("navigation", { name: "主流程步骤" })
          .getByRole("button", { name: /目录/ })
          .click();
        await page.getByRole("button", { name: "发送并生成完整目录" }).click();
        await expect(page.getByText("响应巡检频次")).toBeVisible();
        expect(
          await page.evaluate((id) => window.projects.readOutlineDraft(id), id),
        ).toBeNull();
        await expect(page.getByText("说明频次和排班")).toBeVisible();
        await page.getByLabel("AI 写作总字数").fill("1600");
        if (direct) {
          await page.getByRole("button", { name: "采纳并确认目录" }).click();
          await expect(
            page.getByRole("button", { name: "继续下一步" }),
          ).toBeEnabled();
          await page.getByRole("tab", { name: /评分项/ }).click();
          await expect(page.getByText("主响应 · 设备巡检方案")).toBeVisible();
          await page.getByText("查看全部评分依据").click();
          await page.getByLabel("设备巡检方案的主响应章节").selectOption("");
          refine = true;
          await page.getByRole("button", { name: "AI 补齐评分关联" }).click();
          await page.getByRole("button", { name: "采纳评分关联" }).click();
          await expect(page.getByText("已覆盖 1 项")).toBeVisible();
          await expect(
            page.getByLabel("二级标题 1", { exact: true }),
          ).toHaveValue("巡检安排");
          await expect(page.getByLabel("本章预算")).toHaveValue("1600");
          return;
        }
        await page.getByRole("button", { name: "采纳为草稿" }).click();
        await expect(page.getByLabel("本章预算")).toHaveValue("1600");
        await expect(page.getByLabel("第 1 章标题")).toHaveValue(
          "设备巡检方案",
        );
        await expect(
          page.getByRole("button", { name: "确认目录", exact: true }),
        ).toBeEnabled();
        expect(
          (
            await page.evaluate(
              (id) => window.projects.readOutlineScoreMappings(id),
              id,
            )
          )?.items[0].status,
        ).toBe("mapped");
        await page
          .getByRole("button", { name: "确认目录", exact: true })
          .click();
        await expect(
          page.getByRole("button", { name: "继续下一步" }),
        ).toBeEnabled();
        await expect(
          page.getByRole("navigation", { name: "投标目录树" }),
        ).toContainText("巡检安排");
        await expect(page.getByLabel("小节写作要点")).toHaveValue(
          "说明频次和排班",
        );
        refine = true;
        await page.getByLabel("目录调整要求").fill("增加夜间巡检");
        await page.getByRole("button", { name: "AI 细化本章" }).click();
        await page.getByRole("button", { name: "采纳本章调整" }).click();
        await expect(
          page.getByLabel("二级标题 1", { exact: true }),
        ).toHaveValue("夜间巡检安排");
        await page
          .getByRole("button", { name: "确认目录", exact: true })
          .click();
        await expect(
          page.getByRole("button", { name: "继续下一步" }),
        ).toBeEnabled();
        await page.getByRole("button", { name: "切换到上一版目录" }).click();
        await page.getByRole("button", { name: "恢复目录和评分" }).click();
        await expect(
          page.getByLabel("二级标题 1", { exact: true }),
        ).toHaveValue("巡检安排");
      } finally {
        server.close();
        await app.close();
      }
    },
  );

test("没有目录候选时手工建章，映射评分后从多处服务时间中确认一处", async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    const file = test.info().outputPath("多处期限.docx");
    const zip = await JSZip.loadAsync(
      await readFile(resolve("resources/fixtures/lot-scores.docx")),
    );
    const xml = await zip.file("word/document.xml")!.async("string");
    zip.file(
      "word/document.xml",
      xml.replace(
        "<w:tbl>",
        "<w:p><w:r><w:t>服务时间：自验收之日起三年</w:t></w:r></w:p><w:tbl>",
      ),
    );
    await writeFile(file, await zip.generateAsync({ type: "nodebuffer" }));
    await prepareFirstLot(app, page, file);
    await page.reload();
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: "手工建章测试" }).click();
    const flow = page.getByRole("navigation", { name: "主流程步骤" });
    await flow.getByRole("button", { name: /目录/ }).click();
    await expect(page.getByText(/未识别出一级章节/)).toBeVisible();
    await page.getByRole("button", { name: "新增章节" }).click();
    await page.getByLabel("第 1 章标题").fill("人工补入的方案");
    await page.getByLabel("第 1 章写作要求").fill("突出巡检频次");
    await page
      .getByLabel("设备巡检方案的主响应章节")
      .selectOption({ label: "人工补入的方案" });

    await page.getByRole("button", { name: "确认目录", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "继续下一步" }),
    ).toBeEnabled();
    await expect(
      page.getByRole("button", { name: "继续下一步" }),
    ).toBeEnabled();
    await flow.getByRole("button", { name: /项目事实/ }).click();
    const confirm = page.getByRole("button", { name: "确认服务期限" });
    await expect(confirm).toBeDisabled();
    await page.getByRole("radio", { name: "采用第 2 处服务期限" }).check();
    await confirm.click();
    await expect(page.getByText("服务期限已确认")).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("自验收之日起三年", { exact: true }),
    ).toBeVisible();
  } finally {
    await app.close();
  }
});

test("多标段解析和选章可追溯，旧草稿不会套到新解析或新标段", async () => {
  test.setTimeout(60_000);
  const name = "标段选择测试";
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.getByRole("button", { name: "创建项目" }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, resolve("resources/fixtures/lot-scores.docx"));
    await page.getByRole("button", { name: "添加文件" }).click();
    const confirm = page.getByRole("button", { name: "确认并开始本地解析" });
    const second = page.getByRole("radio", { name: "第二标段：管网维护" });
    await expect(second).toBeVisible();
    await expect(second).not.toBeChecked();
    await expect(confirm).toBeDisabled();
    await page.getByPlaceholder("按关键词搜索原文").fill("不存在的文本");
    await page.getByRole("button", { name: "lot-scores.docx · 块 3" }).click();
    await expect(page.locator('[data-ordinal="3"]')).toContainText(
      "第二标段：管网维护",
    );
    await second.check();
    await page.getByRole("button", { name: "确认并开始本地解析" }).click();
    await expect(
      page.getByRole("heading", { name: "招标解析", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "确认并进入目录编制" }),
    ).toBeEnabled();
    await page

      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /导入招标文件/ })
      .click();
    await page.getByRole("button", { name: "查看已锁定范围" }).click();
    const range = page.getByRole("dialog", { name: "核对投标范围" });
    await expect(range).toContainText("每月检查管网。");
    await expect(range).not.toContainText("每周巡检主机。");
  } finally {
    await app.close();
  }
  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: name }).click();
    await expect(
      page.getByRole("radio", { name: "第二标段：管网维护" }),
    ).toBeChecked();

    await page.getByRole("button", { name: "查看已锁定范围" }).click();
    const range = page.getByRole("dialog", { name: "核对投标范围" });
    await expect(range).toContainText("已锁定版本 V1");
    await expect(range).toContainText("每月检查管网。");
    await page.keyboard.press("Escape");
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /招标解析/ })
      .click();
    await expect(
      page.getByRole("button", { name: "确认并进入目录编制" }),
    ).toBeEnabled();
    const details = page.locator("dd").filter({ hasText: "LOT-B" });
    await expect(details).toBeVisible();
    await page.getByPlaceholder("按关键词搜索原文").fill("不存在的文本");
    await details
      .getByRole("button", { name: "lot-scores.docx · 第 1 代 · 块 4" })
      .click();
    await expect(page.locator('[data-ordinal="4"]')).toContainText("LOT-B");
    await page.reload();
    await expect(page.locator("dd").filter({ hasText: "LOT-B" })).toBeVisible();
    const info = page.locator("#analysis-projectInfo");
    await info.getByText("更多操作").click();
    await expect(info.getByText(/结果 V1 · 投标范围 V1/)).toBeVisible();
    await info.getByRole("button", { name: "编辑", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "编辑项目信息" });
    await editor.getByLabel("项目编号").fill("复核编号 B");
    await editor.getByRole("button", { name: "保存修改" }).click();
    await expect(page.getByText("用户修改", { exact: true })).toBeVisible();
    await page.reload();
    const edited = page.locator("dd").filter({ hasText: "复核编号 B" });
    await edited.getByRole("button", { name: /块 4/ }).click();
    await expect(page.locator('[data-ordinal="4"]')).toContainText("LOT-B");

    const scoringTable = page.getByRole("table", { name: "解析评分项" });
    const score = scoringTable
      .getByRole("row")
      .filter({ hasText: "管网维护方案" });
    await expect(
      score.getByRole("cell", { name: "12.5", exact: true }),
    ).toBeVisible();
    await expect(score).toContainText("覆盖巡检和应急修复得 12.5 分。");
    await expect(
      scoringTable.getByRole("row").filter({ hasText: "设备巡检方案" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "通用评分说明" }),
    ).toBeVisible();
    await page
      .locator("#analysis-techRequirements")
      .getByRole("button", { name: "编辑", exact: true })
      .click();
    const scoreEditor = page.getByRole("dialog", { name: "编辑技术评分要求" });
    await scoreEditor.getByLabel("评分项 1 · 分值").fill("0");
    await expect(
      scoreEditor.getByRole("button", { name: "保存修改" }),
    ).toBeDisabled();
    await scoreEditor.getByLabel("评分项 1 · 分值").fill("13.25");
    await scoreEditor
      .getByLabel("评分项 1 · 标准")
      .fill("巡检和应急修复均达标得 13.25 分。");
    await scoreEditor.getByLabel("评分说明 1").fill("由评委分别打分。");
    await scoreEditor.getByRole("button", { name: "保存修改" }).click();
    await expect(
      score.getByRole("cell", { name: "13.25", exact: true }),
    ).toBeVisible();
    await expect(score).toContainText("巡检和应急修复均达标得 13.25 分。");
    await expect(
      page.getByRole("navigation", { name: "需要核对" }),
    ).toContainText("技术评分合计 13.25 分，原表合计 12.5 分");
    await page
      .getByRole("paragraph")
      .filter({ hasText: "由评委分别打分。" })
      .getByRole("button", { name: /块 5 · 行 3/ })
      .click();
    await expect(
      page.locator('[data-ordinal="5"] tr[aria-current="true"]'),
    ).toContainText("评委独立打分。");
    await page.getByPlaceholder("按关键词搜索原文").fill("不存在的文本");
    await score.getByRole("button", { name: /块 5 · 行 2/ }).click();
    await expect(page.locator('[data-ordinal="5"]')).toContainText(
      "管网维护方案",
    );
    await expect(
      page.locator('[data-ordinal="5"] tr[aria-current="true"]'),
    ).toContainText("覆盖巡检和应急修复得 12.5 分。");
    await page.reload();

    await expect(score).toBeVisible();

    const term = page
      .locator("dd")
      .filter({ hasText: "自开工通知之日起十二个月" });
    await expect(term).toBeVisible();
    await expect(
      page.locator("dd").filter({ hasText: "合同签订之日起六个月" }),
    ).toHaveCount(0);
    await page.getByPlaceholder("按关键词搜索原文").fill("不存在的文本");
    await term.getByRole("button", { name: /块 6 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="6"] tr[aria-current="true"]'),
    ).toContainText("每月底提交巡检报告。");

    const clauses = page.getByRole("list", { name: "响应文件要求条款" });
    await expect(clauses.getByRole("listitem")).toHaveCount(2);
    await expect(clauses).toContainText("技术部分须附管网巡检目录。");
    await info.getByText("更多操作").click();
    await page.getByRole("button", { name: "填写人工结论" }).click();
    await page
      .getByLabel("人工结论", { exact: true })
      .selectOption("not_applicable");
    await expect(
      page.getByRole("button", { name: "确认并保存结论" }),
    ).toBeDisabled();
    await page
      .getByLabel("核对依据")
      .fill("本标段按框架协议单独登记项目信息。");
    await page.getByRole("button", { name: "确认并保存结论" }).click();
    await expect(page.getByText("人工确认为「不适用」")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "开始本地解析" }),
    ).toHaveCount(0);
    const overview = page.getByRole("list", { name: "项目概述原文" });
    await expect(overview.getByRole("listitem")).toHaveCount(1);
    await expect(overview).toContainText("本标段负责城区管网维护。");

    await expect(
      page.locator("dd").filter({ hasText: "测试管网中心" }),
    ).toBeVisible();
    await expect(
      page.locator("dd").filter({ hasText: "采购联络员" }),
    ).toBeVisible();
    await expect(
      page
        .locator("dd")
        .filter({ hasText: /代理联络员|00000002|甲标段测试单位/ }),
    ).toHaveCount(0);
    for (const [title, label, value] of [
      ["项目概述", "第 1 段", "本标段负责城区管网日常维护。"],
      ["响应文件要求", "第 2 段", "附件应注明复核后的版本号。"],
      ["甲方信息", "联系电话", "010-00000003"],
      ["交货和服务要求", "交付要求", "每月底提交经复核的巡检报告。"],
    ]) {
      await page
        .getByRole("region", { name: new RegExp(title) })
        .getByRole("button", { name: "编辑", exact: true })
        .click();
      const dialog = page.getByRole("dialog", { name: `编辑${title}` });
      await dialog.getByLabel(label, { exact: true }).fill(value);
      await dialog.getByRole("button", { name: "保存修改" }).click();
      await expect(
        page
          .getByRole("region", { name: new RegExp(title) })
          .getByText("用户修改", { exact: true }),
      ).toBeVisible();
      await expect(page.getByText(value, { exact: true })).toBeVisible();
    }
    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /目录/ }).click();
    await expect(
      page.getByText("请先确认当前投标范围的招标解析结果。"),
    ).toBeVisible();
    await expect(
      page.getByText("巡检和应急修复均达标得 13.25 分。", { exact: true }),
    ).toHaveCount(0);
    await steps.getByRole("button", { name: /招标解析/ }).click();
    await page.getByRole("button", { name: "确认并进入目录编制" }).click();
    await expect(
      page.getByRole("heading", { name: "目录编制", exact: true }),
    ).toBeVisible();
  } finally {
    await reopened.close();
  }
  const finalApp = await launch();
  try {
    const page = await finalApp.firstWindow();
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: name }).click();
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /目录/ })
      .click();
    const candidates = page.getByRole("list", { name: "一级目录候选" });
    await expect(candidates.getByRole("listitem")).toHaveCount(2);
    await expect(candidates.getByRole("listitem").first()).toContainText(
      "巡检实施方案",
    );
    await candidates
      .getByRole("listitem")
      .last()
      .getByRole("button", { name: /块 10 · 行 3/ })
      .click();
    await expect(
      page.locator('[data-ordinal="10"] tr[aria-current="true"]'),
    ).toContainText("应急修复方案");
    const basis = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "目录评分依据" }) });
    const oldSaveTime = await page.getByText(/^已保存 \d/).innerText();
    await finalApp.evaluate(() => {
      const Clock = Date;
      const savedAt = Clock.now() + 3_600_000;
      globalThis.Date = new Proxy(Clock, {
        construct(target, args) {
          return Reflect.construct(target, args.length ? args : [savedAt]);
        },
      });
    });
    const second = candidates.getByRole("checkbox", { name: "应急修复方案" });
    await second.check();
    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /招标解析/ }).click();
    await steps.getByRole("button", { name: /目录/ }).click();
    await expect(
      page.getByText("草稿已保存 · 1 章", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/^已保存 \d/)).not.toHaveText(oldSaveTime);
    const updatedAt = await page.evaluate(async (projectName) => {
      const records = await window.projects.list();
      return records.find((project) => project.name === projectName)!.updatedAt;
    }, name);
    const listTime = await page.evaluate(
      (date) =>
        new Intl.DateTimeFormat("zh-CN", {
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date(date)),
      updatedAt,
    );
    await page.getByRole("button", { name: "返回项目列表" }).click();
    const listRow = page.getByRole("row").filter({ hasText: name });
    await expect(listRow).toContainText(listTime);
    await listRow.click();
    await steps.getByRole("button", { name: /目录/ }).click();
    await expect(page.getByRole("button", { name: "确认目录" })).toBeDisabled();
    const flow = page.getByRole("navigation", { name: "主流程步骤" });
    const openFacts = () =>
      flow.getByRole("button", { name: /项目事实/ }).click();
    await openFacts();
    await expect(page.getByText("服务期限已确认")).toBeVisible();
    await expect(page.getByText("请先确认当前一级目录")).toHaveCount(0);
    await flow.getByRole("button", { name: /目录/ }).click();
    await expect(basis).toContainText("评分结果 V2");
    await expect(basis).toContainText("巡检和应急修复均达标得 13.25 分。");
    await expect(basis).not.toContainText("由评委分别打分。");
    const chapter = basis.getByRole("combobox", {
      name: "管网维护方案的主响应章节",
    });
    await page.getByText(/从招标原文选章/).click();
    const inspection = candidates.getByRole("checkbox", {
      name: "巡检实施方案",
    });
    await inspection.check();
    await expect(
      chapter.getByRole("option", { name: "巡检实施方案" }),
    ).toHaveCount(1);
    await inspection.uncheck();
    await expect(
      chapter.getByRole("option", { name: "巡检实施方案" }),
    ).toHaveCount(0);
    await chapter.selectOption({ label: "应急修复方案" });

    await expect(basis.getByText("已覆盖 1 项")).toBeVisible();
    await expect(basis.getByText("待处理 0 项")).toBeVisible();
    const confirmOutline = page.getByRole("button", {
      name: "确认目录",
      exact: true,
    });
    await inspection.check();
    await expect(
      page.getByRole("navigation", { name: "投标目录树" }),
    ).toContainText("巡检实施方案");
    await expect(inspection).toBeChecked();
    await inspection.uncheck();
    await confirmOutline.click();
    await expect(
      page.getByRole("button", { name: "继续下一步" }),
    ).toBeEnabled();
    await expect(
      page
        .getByRole("navigation", { name: "主流程步骤" })
        .getByRole("button", { name: /目录/ }),
    ).toContainText("已完成");

    const suboutline = page.locator("section").filter({
      has: page.getByRole("heading", { name: "投标文件目录", exact: true }),
    });
    const review = page.locator("section").filter({
      has: page.getByRole("heading", { name: "目录审核", exact: true }),
    });
    await expect(review).toContainText("1 条待处理");
    await expect(review).toContainText("评分响应只能整章写作");
    await expect(
      review.getByRole("button", { name: "运行 AI 检查" }),
    ).toBeDisabled();
    await expect(review).toContainText(
      "请先在设置中保存文本模型，才能运行 AI 检查。",
    );
    await expect(review).toContainText("尚未运行 AI 检查");
    await suboutline.getByRole("button", { name: "添加二级节" }).click();
    await suboutline
      .getByLabel("二级标题 1", { exact: true })
      .fill("应急响应流程");
    await suboutline.getByRole("button", { name: "添加三级节" }).click();
    await suboutline
      .getByLabel("三级标题 1.1", { exact: true })
      .fill("接报与复核");
    await confirmOutline.click();
    await expect(
      page.getByRole("navigation", { name: "投标目录树" }),
    ).toContainText("接报与复核");
    await expect(review).toContainText("0 条待处理");
    await flow.getByRole("button", { name: /写作与回填/ }).click();
    await expect(
      page.getByRole("combobox", { name: "写作章节" }),
    ).toContainText("1.1.1 接报与复核");
    await flow.getByRole("button", { name: /目录/ }).click();
    await expect(
      suboutline.getByLabel("三级标题 1.1", { exact: true }),
    ).toHaveValue("接报与复核");
    await suboutline.getByRole("button", { name: "移除二级节" }).click();
    await confirmOutline.click();
    await expect(
      page.getByRole("navigation", { name: "投标目录树" }),
    ).not.toContainText("接报与复核");
    await expect(review).toContainText("1 条待处理");
    await review.getByRole("button", { name: "忽略", exact: true }).click();
    await review.getByLabel("忽略理由").fill("本章按整章写作");
    await review.getByRole("button", { name: "确认忽略" }).click();
    await expect(review).toContainText("0 条待处理");
    await expect(review).toContainText("已处理 1 条");

    await basis.getByText("查看全部评分依据").click();
    await basis.getByRole("button", { name: /块 5 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="5"] tr[aria-current="true"]'),
    ).toContainText("覆盖巡检和应急修复得 12.5 分。");
    await openFacts();
    const factPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "服务期限", exact: true }),
    });
    await expect(
      factPanel.getByText("自开工通知之日起十二个月", { exact: true }),
    ).toBeVisible();
    await factPanel.getByRole("button", { name: /块 6 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="6"] tr[aria-current="true"]'),
    ).toContainText("自开工通知之日起十二个月");
    const openWriting = () =>
      flow.getByRole("button", { name: /写作与回填/ }).click();
    const evidence = page.locator("section").filter({
      has: page.getByRole("heading", { name: "本章写作依据", exact: true }),
    });
    await openWriting();
    const plan = page.locator("section").filter({
      has: page.getByRole("heading", { name: "本章写作计划", exact: true }),
    });
    await page.locator("summary").filter({ hasText: "离线演练工具" }).click();
    const rehearsal = page.locator("section").filter({
      has: page.getByRole("heading", { name: "单节离线演练", exact: true }),
    });
    await expect(
      rehearsal.getByRole("button", { name: "运行离线演练" }),
    ).toBeDisabled();
    await openFacts();
    await expect(factPanel.getByText("服务期限已确认")).toBeVisible();

    const factSheet = page.locator("section").filter({
      has: page.getByRole("heading", { name: "事实表", exact: true }),
    });
    await factSheet.getByRole("button", { name: "更多操作" }).click();
    await expect(
      factSheet.getByRole("button", { name: "确认事实" }),
    ).toBeDisabled();
    await factSheet.getByRole("button", { name: "新增分组" }).click();
    await factSheet.getByLabel("分组标题").fill("手工录入");
    await factSheet.getByRole("button", { name: "新增条目" }).click();
    await factSheet.getByLabel("事实名").fill("投标人名称");
    await factSheet.getByRole("button", { name: "删除分组" }).click();
    await factSheet.getByText("批量导入公司资料").click();
    await factSheet.getByLabel("选择公司资料").setInputFiles({
      name: "公司信息.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(
        "| 字段 | 内容 |\n| --- | --- |\n| 投标人名称 | 福建省二建建设集团有限公司 |\n| 联系电话 | 12345678901 |\n| 公司类型 | 集团 |",
      ),
    });
    await expect(factSheet.getByText(/可选 2 项，跳过 1 项/)).toBeVisible();
    await factSheet.getByRole("checkbox", { name: /公司类型/ }).uncheck();
    await factSheet
      .getByRole("button", { name: "加入事实表草稿（1）" })
      .click();
    await expect(factSheet.getByLabel("分组标题")).toHaveValue("公司信息");
    await expect(factSheet.getByLabel("事实名")).toHaveValue("投标人名称");
    await expect(factSheet.getByLabel("统一口径")).toHaveValue(
      "福建省二建建设集团有限公司",
    );
    await expect(factSheet.getByLabel("来源说明")).toHaveValue(
      "公司信息.md · 第 3 行",
    );
    await expect(
      factSheet.getByRole("button", { name: "确认事实" }),
    ).toBeDisabled();
    await factSheet.getByRole("button", { name: "保存事实表" }).click();
    await expect(factSheet.getByText("待确认")).toBeVisible();
    await factSheet.getByRole("button", { name: "确认事实" }).click();
    await expect(factSheet.getByText("V1 已确认")).toBeVisible();
    await factSheet
      .getByLabel("统一口径")
      .fill("福建省二建建设集团有限公司（联合体）");
    await factSheet.getByRole("button", { name: "保存事实表" }).click();
    await expect(factSheet.getByText("V2 待重新确认")).toBeVisible();
    await expect(factSheet.getByText("事实表需重新确认")).toBeVisible();
    await factSheet.getByRole("button", { name: "确认事实" }).click();
    await expect(factSheet.getByText("V2 已确认")).toBeVisible();
    // 引用查看：此时还没有采用过正文，这条事实没有被引用。
    await expect(factSheet.getByText("暂无已采用正文引用")).toBeVisible();

    // AI 补全值：保存并确认后标为待核实，核实后转为已核实且核实入口随之消失。
    await factSheet.getByRole("button", { name: "新增条目" }).click();
    await factSheet.getByLabel("事实名").nth(1).fill("拟派技术负责人");
    await factSheet
      .getByLabel("统一口径")
      .nth(1)
      .fill("林晓峰，电气自动化工程师");
    await factSheet.getByLabel("来源类型").nth(1).selectOption("ai");
    await factSheet.getByLabel("来源说明").nth(1).fill("AI 补全，待人工核对");
    await factSheet.getByRole("button", { name: "保存事实表" }).click();
    await expect(factSheet.getByText("V3 待重新确认")).toBeVisible();
    await factSheet.getByRole("button", { name: "确认事实" }).click();
    await expect(factSheet.getByText("V3 已确认")).toBeVisible();
    await expect(
      factSheet.getByText("AI 补全，待核实", { exact: true }),
    ).toBeVisible();
    await expect(flow.getByRole("button", { name: /项目事实/ })).toContainText(
      "待确认",
    );
    await factSheet.getByRole("button", { name: "核实补全值" }).click();
    await expect(
      factSheet.getByText("AI 补全，已核实", { exact: true }),
    ).toBeVisible();
    await expect(
      factSheet.getByRole("button", { name: "核实补全值" }),
    ).toHaveCount(0);

    await expect(flow.getByRole("button", { name: /项目事实/ })).toContainText(
      "已完成",
    );
    await factSheet.getByRole("button", { name: "返回核对" }).click();
    await factSheet.getByLabel("搜索事实").fill("投标人名称");
    const inlineValue = factSheet.getByLabel("投标人名称统一口径");
    await inlineValue.fill("福建省二建建设集团有限公司");
    await inlineValue.blur();
    await expect(factSheet.getByText("V4 待重新确认")).toBeVisible();
    await factSheet.getByRole("button", { name: "确认并进入写作" }).click();
    await expect(
      page.getByLabel("写作章节").locator("option:checked"),
    ).toHaveText("应急修复方案");
    const mappedScores = evidence.getByRole("list", {
      name: "本章适用技术评分",
    });
    await expect(mappedScores).toContainText(
      "巡检和应急修复均达标得 13.25 分。",
    );
    await expect(mappedScores).not.toContainText("由评委分别打分。");
    await expect(evidence.getByText("已确认服务期限")).toBeVisible();
    await mappedScores.getByRole("button", { name: /块 5 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="5"] tr[aria-current="true"]'),
    ).toContainText("覆盖巡检和应急修复得 12.5 分。");
    await evidence.getByRole("button", { name: /块 6 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="6"] tr[aria-current="true"]'),
    ).toContainText("自开工通知之日起十二个月");
    await page.locator("summary").filter({ hasText: "离线演练工具" }).click();
    await expect(rehearsal).toContainText("先保存本章写作计划");
    const materialPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "AI 正文", exact: true }),
    });
    const materialToggle = materialPanel.getByRole("button", {
      name: "查看材料",
    });
    await expect(materialToggle).toHaveAttribute("aria-expanded", "false");
    await materialToggle.press("Enter");
    await expect(materialPanel).toContainText(
      "先保存本章写作计划，再查看拟发送材料。",
    );
    const readProposedMaterial = () =>
      page.evaluate(async () => {
        const [project] = await window.projects.list();
        const draft = await window.projects.readOutlineDraft(project.id);
        const active = draft?.chapters.find(
          (entry) => entry.title === "应急修复方案",
        );
        if (!active) throw new Error("样本应包含应急修复方案");
        return window.projects.readSectionModelMaterial(project.id, active.id);
      });
    expect(await readProposedMaterial()).toEqual({
      status: "blocked",
      reason: "plan_required",
    });
    await expect(plan).toContainText("本地建议 · 未保存");
    await plan.getByRole("button", { name: "拟定写作计划" }).click();
    const planEditor = page.getByRole("dialog", { name: "编辑本章写作计划" });
    await expect(planEditor.getByLabel("写作重点")).toHaveValue(
      /逐项回应本章已映射的技术评分/,
    );
    await planEditor
      .getByLabel("写作重点")
      .fill("按应急响应级别安排联络和复盘。");
    await planEditor.getByLabel("目标字数").fill("99");
    await expect(
      planEditor.getByRole("button", { name: "保存写作计划" }),
    ).toBeDisabled();
    await planEditor.getByLabel("目标字数").fill("880");
    await planEditor.getByLabel("计划使用表格").check();
    await planEditor.getByRole("button", { name: "取消", exact: true }).click();
    await expect(
      planEditor.getByRole("button", { name: "放弃计划修改" }),
    ).toBeVisible();
    await planEditor.getByRole("button", { name: "继续编辑" }).click();
    await expect(planEditor.getByLabel("写作重点")).toHaveValue(
      "按应急响应级别安排联络和复盘。",
    );
    await planEditor.getByLabel("写作重点").fill("联系电话：010-00000000");
    await planEditor.getByRole("button", { name: "保存写作计划" }).click();
    await expect(materialPanel).toContainText("本章材料含明确标注的敏感信息");
    await expect(materialPanel).not.toContainText("010-00000000");
    expect(await readProposedMaterial()).toEqual({
      status: "blocked",
      reason: "sensitive_material",
    });
    await plan
      .getByRole("button", { name: "编辑写作计划", exact: true })
      .click();
    await expect(planEditor.getByLabel("写作重点")).toHaveValue(
      "联系电话：010-00000000",
    );
    await planEditor
      .getByLabel("写作重点")
      .fill("按应急响应级别安排联络和复盘。");
    await planEditor.getByRole("button", { name: "保存写作计划" }).click();
    await expect(planEditor).toHaveCount(0);
    await expect(plan).toContainText("写作计划已保存");
    await expect(plan).toContainText("880 字");
    await expect(materialPanel).toContainText("本机材料预览");
    await expect(materialPanel).toContainText("按应急响应级别安排联络和复盘。");
    const previewExcerpts = materialPanel.getByRole("list", {
      name: "拟发送原文摘录",
    });
    await expect(previewExcerpts.getByRole("listitem")).toHaveCount(2);
    await expect(previewExcerpts).toContainText(
      "覆盖巡检和应急修复得 12.5 分。",
    );
    await expect(
      materialPanel.getByRole("list", { name: "已确认技术评分" }),
    ).toContainText("巡检和应急修复均达标得 13.25 分。");
    await expect(materialPanel).not.toContainText("由评委分别打分。");
    await previewExcerpts.getByRole("button", { name: /块 5 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="5"] tr[aria-current="true"]'),
    ).toContainText("覆盖巡检和应急修复得 12.5 分。");
    await materialPanel.getByRole("button", { name: "收起材料" }).click();
    await expect(previewExcerpts).toHaveCount(0);
    const proposed = await readProposedMaterial();
    expect(Object.keys(proposed).sort()).toEqual([
      "data",
      "materialBytes",
      "reviewKey",
      "sources",
      "status",
    ]);
    expect(proposed).toMatchObject({
      status: "ready",
      materialBytes: expect.any(Number),
      data: {
        chapterTitle: "应急修复方案",
        plan: { focus: "按应急响应级别安排联络和复盘。", targetWords: 880 },
        servicePeriod: {
          value: "自开工通知之日起十二个月",
          sourceId: "source-1",
        },
        criteria: [{ name: "管网维护方案", sourceId: "source-2" }],
        excerpts: [
          { id: "source-1", kind: "service_period", truncated: false },
          {
            id: "source-2",
            kind: "technical_criterion",
            text: "覆盖巡检和应急修复得 12.5 分。",
          },
        ],
      },
      sources: [
        { id: "source-1", source: { ordinal: 6, row: 2 } },
        { id: "source-2", source: { ordinal: 5, row: 2 } },
      ],
    });
    expect(JSON.stringify(proposed)).not.toMatch(
      /由评委分别打分|materialJson|requestJson|system/,
    );
    // 配图计划随材料发送，只含方式和数量，不含任何路径或提示词。
    expect(proposed).toMatchObject({
      data: {
        plan: {
          wantsImage: false,
          figureMethods: [],
          figureQuota: 0,
        },
      },
    });
    const received: string[] = [];
    const provider = createServer(async (request, response) => {
      const parts: Buffer[] = [];
      for await (const part of request) parts.push(Buffer.from(part));
      received.push(Buffer.concat(parts).toString("utf8"));
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          usage: { prompt_tokens: 17, completion_tokens: 29 },
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  format: "markdown",
                  body: "模型候选：核对巡检记录，并将异常处置纳入复盘。\n\n表：巡检记录\n| 环节 | 记录 |\n| --- | --- |\n| 巡检 | 核对现场记录 |",
                  citationIds: ["source-2"],
                  factIds: [],
                }),
              },
            },
          ],
        }),
      );
    });
    provider.listen({ host: "127.0.0.1", port: 0 });
    await once(provider, "listening");
    try {
      const address = provider.address();
      if (!address || typeof address === "string")
        throw new Error("模型测试服务未启动");
      const baseUrl = `http://127.0.0.1:${address.port}/v1`;
      const saved = await page.evaluate(async (baseUrl) => {
        const config = await window.settings.readTextModel();
        if (config.status !== "empty") throw new Error("模型配置应为空");
        return window.settings.saveTextModel({
          expectedRevision: config.revision,
          model: {
            baseUrl,
            model: "synthetic-section",
            jsonMode: true,
            timeoutMs: 5_000,
          },
          apiKey: "model-fixture-key",
        });
      }, baseUrl);
      expect(saved.status).toBe("saved");
      await materialPanel.getByRole("button", { name: "查看材料" }).click();
      const generate = materialPanel.getByRole("button", {
        name: "生成模型候选",
      });
      await page.getByRole("button", { name: "生成全文", exact: true }).click();
      const full = page.getByRole("dialog", {
        name: "发送所选小节材料并批量生成候选",
      });
      await expect(full).toContainText("应急修复方案");
      await full.getByRole("button", { name: "返回核对" }).click();
      expect(received).toHaveLength(0);
      await generate.click();
      const consent = page.getByRole("dialog", {
        name: "发送本章材料并生成候选",
      });
      await expect(consent).toContainText(baseUrl);
      expect(received).toHaveLength(0);
      await consent.getByRole("button", { name: "返回核对" }).click();
      expect(received).toHaveLength(0);
      await generate.click();
      await consent.getByRole("button", { name: "发送并生成" }).click();
      await expect(materialPanel).toContainText("模型候选：核对巡检记录");
      expect(received).toHaveLength(1);
      const payload = JSON.parse(received[0]);
      expect(JSON.parse(payload.messages[1].content)).toEqual(
        proposed.status === "ready" && proposed.data,
      );
      expect(received[0]).not.toMatch(/reviewKey|model-fixture-key|fileId/);
      await materialPanel
        .getByRole("group", { name: "模型候选出处" })
        .getByRole("button", { name: /块 5 · 行 2/ })
        .click();
      await expect(
        page.locator('[data-ordinal="5"] tr[aria-current="true"]'),
      ).toContainText("覆盖巡检和应急修复得 12.5 分。");
      await materialPanel.getByRole("button", { name: "收起材料" }).click();
    } finally {
      provider.closeAllConnections();
      provider.close();
    }
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "任务中心" })
      .click();
    await expect(
      page.getByRole("row").filter({ hasText: "单节模型写作" }),
    ).toContainText("已完成");
    const taskDetail = page.getByRole("complementary").filter({
      has: page.getByText("任务详情", { exact: true }),
    });
    await expect(taskDetail).toContainText("应急修复方案");
    await expect(taskDetail).toContainText("输入 17，输出 29 tokens");
    await expect(taskDetail).not.toContainText("model-fixture-key");
    await taskDetail.getByRole("button", { name }).click();
    const writingChapter = page.getByLabel("写作章节");
    await expect(writingChapter.locator("option:checked")).toHaveText(
      "应急修复方案",
    );
    expect(new URL(page.url()).hash.split("/").at(-1)).toBe(
      encodeURIComponent(await writingChapter.inputValue()),
    );
    await page.getByRole("tab", { name: /AI 调用/ }).click();
    const aiCalls = page.getByRole("tabpanel", { name: /AI 调用/ });
    await expect(aiCalls).toContainText("synthetic-section");
    await expect(
      aiCalls.getByRole("row").filter({ hasText: "应急修复方案" }),
    ).toContainText("成功");
    await page
      .getByTestId("bottom")
      .getByRole("button", { name: "收起底部面板" })
      .click();
    await page.locator("summary").filter({ hasText: "离线演练工具" }).click();
    await rehearsal.getByRole("button", { name: "运行离线演练" }).click();
    await expect(rehearsal).toContainText("离线候选已保存");
    await expect(rehearsal.getByLabel("离线候选预览")).toContainText(
      "计划篇幅：880 字。",
    );
    await expect(rehearsal).toContainText("不是投标正文");
    await rehearsal.getByRole("button", { name: /块 6 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="6"] tr[aria-current="true"]'),
    ).toContainText("自开工通知之日起十二个月");
    await expect(
      rehearsal.getByRole("button", { name: /采用|导出/ }),
    ).toHaveCount(0);
    await page.locator("summary").filter({ hasText: "本地规则草稿" }).click();
    await page.getByRole("button", { name: "生成本地草稿" }).click();
    const candidate = page.locator("section").filter({
      has: page.getByRole("heading", { name: "正文候选", exact: true }),
    });
    const adopted = page.locator("section").filter({
      has: page.getByRole("heading", { name: "已采用正文", exact: true }),
    });
    await page
      .locator("summary")
      .filter({ hasText: "全文统计与一致性检查" })
      .click();
    const wordCount = page.locator("section").filter({
      has: page.getByRole("heading", { name: "全文统计", exact: true }),
    });
    const consistency = page.locator("section").filter({
      has: page.getByRole("heading", { name: "全文一致性", exact: true }),
    });
    await expect(candidate.getByText("候选尚未采用")).toBeVisible();
    await expect(candidate.getByText("本地规则 · 未调用模型")).toBeVisible();
    await expect(adopted.getByText("本节尚无已采用正文。")).toBeVisible();
    const bodyLength = adopted.getByRole("group", { name: "正文字数" });
    await expect(bodyLength).toHaveCount(0);
    await expect(wordCount).toContainText("合计 0 字");
    await expect(consistency).toContainText("已核对 0/");
    await expect(consistency).toContainText("未发现冲突");
    await candidate.getByRole("button", { name: /块 6 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="6"] tr[aria-current="true"]'),
    ).toContainText("自开工通知之日起十二个月");
    const openExport = () =>
      flow.getByRole("button", { name: /复核与导出/ }).click();
    await openExport();
    await expect(
      page.getByText("请先采用至少一节基于当前版本的正文。"),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "导出 Word 草稿" }),
    ).toHaveCount(0);
    await openWriting();
    await page.locator("summary").filter({ hasText: "本地规则草稿" }).click();
    const layout = page.locator("section").filter({
      has: page.getByRole("heading", { name: "版式检查", exact: true }),
    });
    await page
      .locator("summary")
      .filter({ hasText: "全文统计与一致性检查" })
      .click();
    await layout.getByRole("button", { name: "检查版式" }).click();
    await expect(layout).toContainText("本节尚未采用正文");
    await candidate.getByRole("button", { name: "采用此候选" }).click();
    await expect(layout).toContainText("未发现版式问题");
    await expect(
      adopted.getByText("本项目服务期限：自开工通知之日起十二个月"),
    ).toBeVisible();
    await expect(bodyLength).toContainText("正文 19 字");
    await expect(bodyLength).toContainText("计划 880 字");
    await expect(wordCount).toContainText("合计 19 字");
    await expect(consistency).toContainText("已核对 1/");
    await consistency.getByText(/查看台账/).click();
    await expect(
      consistency.getByRole("row").filter({ hasText: "服务期限" }),
    ).toContainText("自开工通知之日起十二个月");

    // 字数调整：核对材料后发送，候选须人工采用；此处只生成候选，不改动已采用正文。
    const lengthPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "字数调整", exact: true }),
    });
    await expect(lengthPanel).toContainText("查看拟发送材料（当前 19 字");
    const lengthReceived: string[] = [];
    const lengthProvider = createServer(async (request, response) => {
      const parts: Buffer[] = [];
      for await (const part of request) parts.push(Buffer.from(part));
      const body = Buffer.concat(parts).toString("utf8");
      lengthReceived.push(body);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          usage: { prompt_tokens: 13, completion_tokens: 17 },
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  format: "markdown",
                  body: "本项目服务期限：自开工通知之日起十二个月，按月复核并留存巡检记录。",
                  citationIds: ["source-1"],
                  factIds: [],
                }),
              },
            },
          ],
        }),
      );
    });
    lengthProvider.listen({ host: "127.0.0.1", port: 0 });
    await once(lengthProvider, "listening");
    try {
      const address = lengthProvider.address();
      if (!address || typeof address === "string")
        throw new Error("模型测试服务未启动");
      const baseUrl = `http://127.0.0.1:${address.port}/v1`;
      const saved = await page.evaluate(async (baseUrl) => {
        const config = await window.settings.readTextModel();
        if (config.status !== "ready") throw new Error("模型配置应已保存");
        return window.settings.saveTextModel({
          expectedRevision: config.revision,
          model: {
            baseUrl,
            model: "synthetic-length",
            jsonMode: true,
            timeoutMs: 5_000,
          },
          apiKey: "model-fixture-key",
        });
      }, baseUrl);
      expect(saved.status).toBe("saved");
      const adjust = lengthPanel.getByRole("button", { name: "调整字数" });
      await adjust.click();
      const consent = page.getByRole("dialog", {
        name: "发送当前正文并调整字数",
      });
      expect(lengthReceived).toHaveLength(0);
      await consent.getByRole("button", { name: "返回核对" }).click();
      expect(lengthReceived).toHaveLength(0);
      // 面板挂载时读过旧配置，旧修订会被拒绝；提示后按新修订重发。
      await adjust.click();
      await consent.getByRole("button", { name: "发送并调整" }).click();
      await expect(lengthPanel).toContainText("模型配置已有变化");
      expect(lengthReceived).toHaveLength(0);
      await adjust.click();
      await expect(consent).toContainText(baseUrl);
      await consent.getByRole("button", { name: "发送并调整" }).click();
      await expect(lengthPanel).toContainText("调整后的候选");
      await expect(lengthPanel).toContainText("19 字 → 30 字");
      expect(lengthReceived).toHaveLength(1);
      expect(
        JSON.parse(JSON.parse(lengthReceived[0]).messages[1].content),
      ).toMatchObject({
        direction: "expand",
        currentWords: 19,
        currentBody: "本项目服务期限：自开工通知之日起十二个月",
      });
      expect(lengthReceived[0]).not.toMatch(/model-fixture-key|reviewKey/);
      // 候选不自动采用，当前正文不变；采用前需再次确认。
      await expect(adopted).toContainText(
        "本项目服务期限：自开工通知之日起十二个月",
      );
      await lengthPanel
        .getByRole("button", { name: "采用调整后的正文" })
        .click();
      const adoptLength = page.getByRole("dialog", {
        name: "采用调整后的正文",
      });
      await expect(adoptLength).toContainText("本节已有正文");
      await adoptLength.getByRole("button", { name: "返回复核" }).click();
      await expect(adopted).toContainText(
        "本项目服务期限：自开工通知之日起十二个月",
      );
    } finally {
      lengthProvider.closeAllConnections();
      lengthProvider.close();
    }

    // 模型补充识别：发送前明示确认，结果逐条按材料复核后才列出。
    const consistencyModel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "AI 补充识别", exact: true }),
    });
    await expect(consistencyModel).toContainText("尚未识别");
    const consistencyReceived: string[] = [];
    const consistencyProvider = createServer(async (request, response) => {
      const parts: Buffer[] = [];
      for await (const part of request) parts.push(Buffer.from(part));
      const body = Buffer.concat(parts).toString("utf8");
      consistencyReceived.push(body);
      const material = JSON.parse(JSON.parse(body).messages[1].content) as {
        sections: { id: string; paragraphs: string[] }[];
      };
      const section = material.sections[0];
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          usage: { prompt_tokens: 11, completion_tokens: 13 },
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({
                  issues: [
                    {
                      chapterId: section.id,
                      subject: "服务期限",
                      found: "十八个月",
                      excerpt: section.paragraphs[0],
                    },
                    {
                      chapterId: section.id,
                      subject: "服务期限",
                      found: "二十四个月",
                      excerpt: "本项目服务周期为二十四个月。",
                    },
                  ],
                }),
              },
            },
          ],
        }),
      );
    });
    consistencyProvider.listen({ host: "127.0.0.1", port: 0 });
    await once(consistencyProvider, "listening");
    try {
      const address = consistencyProvider.address();
      if (!address || typeof address === "string")
        throw new Error("模型测试服务未启动");
      const baseUrl = `http://127.0.0.1:${address.port}/v1`;
      const saved = await page.evaluate(async (baseUrl) => {
        const config = await window.settings.readTextModel();
        if (config.status !== "ready") throw new Error("模型配置应已保存");
        return window.settings.saveTextModel({
          expectedRevision: config.revision,
          model: {
            baseUrl,
            model: "synthetic-consistency",
            jsonMode: true,
            timeoutMs: 5_000,
          },
          apiKey: "model-fixture-key",
        });
      }, baseUrl);
      expect(saved.status).toBe("saved");
      const recognize = consistencyModel.getByRole("button", {
        name: "识别散文口径",
      });
      await recognize.click();
      const consent = page.getByRole("dialog", {
        name: "发送台账与正文并识别冲突",
      });
      expect(consistencyReceived).toHaveLength(0);
      await consent.getByRole("button", { name: "返回核对" }).click();
      expect(consistencyReceived).toHaveLength(0);
      // 面板挂载时读过旧配置，旧修订会被拒绝；提示后按新修订重发。
      await recognize.click();
      await consent.getByRole("button", { name: "发送并识别" }).click();
      await expect(consistencyModel).toContainText("模型配置已有变化");
      expect(consistencyReceived).toHaveLength(0);
      await recognize.click();
      await expect(consent).toContainText(baseUrl);
      await consent.getByRole("button", { name: "发送并识别" }).click();
      await expect(consistencyModel).toContainText("1 处模型识别");
      await expect(consistencyModel).toContainText("正文：十八个月");
      // 摘录不在送检正文里的那条不列出。
      await expect(consistencyModel).not.toContainText("二十四个月");
      expect(consistencyReceived).toHaveLength(1);
      expect(consistencyReceived[0]).not.toMatch(/model-fixture-key/);
      await consistencyModel.getByRole("button", { name: /定位到/ }).click();
      await expect(
        page.getByLabel("写作章节").locator("option:checked"),
      ).toHaveText("应急修复方案");
    } finally {
      consistencyProvider.closeAllConnections();
      consistencyProvider.close();
    }
    await wordCount.getByText(/按小节查看/).click();
    await expect(
      wordCount.getByRole("row").filter({ hasText: "应急修复方案" }),
    ).toContainText("已计入");
    await expect(
      flow.getByRole("button", { name: /写作与回填/ }),
    ).toContainText("进行中");
    await openExport();
    await page.getByText(/^全部章节 ·/).click();
    await expect(page.getByRole("list", { name: "待导出章节" })).toContainText(
      "应急修复方案",
    );
    // 先单独导出定稿，再用同一快照导出草稿。
    await page.getByRole("button", { name: "导出 Word 定稿" }).click();
    await expect(
      page.getByRole("button", { name: "当前定稿已保存" }),
    ).toBeDisabled();
    await expect(
      flow.getByRole("button", { name: /复核与导出/ }),
    ).toContainText("已完成");
    await page.getByText(/^导出历史 ·/).click();
    const historyList = page.getByRole("list", { name: "导出记录" });
    const finalName = await historyList
      .getByText(/^技术标定稿-.*[.]docx$/)
      .innerText();
    await expect(
      page.getByRole("heading", { name: "Word 定稿", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "导出 Word 草稿" }).click();
    await expect(
      page.getByRole("button", { name: "当前草稿已保存" }),
    ).toBeDisabled();
    const history = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Word 草稿", exact: true }),
    });
    const nameOnDisk = await history
      .getByText(/^技术标草稿-.*[.]docx$/)
      .textContent();
    const profile = await finalApp.evaluate(({ app }) =>
      app.getPath("userData"),
    );
    const directories = await readdir(resolve(profile, "projects"));
    expect(directories).toHaveLength(1);
    const buffer = await readFile(
      resolve(profile, "projects", directories[0], "exports", nameOnDisk!),
    );
    const extracted = (await mammoth.extractRawText({ buffer })).value;
    expect(extracted).toContain("技术标草稿");
    expect(extracted).toContain("应急修复方案");
    expect(extracted).toContain("自开工通知之日起十二个月");
    expect(extracted).toContain("不可作为定稿");
    // 导出件写入目录域、章节书签和页码引用域；页码由 WPS 更新域得到。
    const exported = await JSZip.loadAsync(buffer);
    const exportedXml = await exported
      .file("word/document.xml")!
      .async("string");
    expect(exportedXml).toContain(" TOC ");
    expect(exportedXml).toContain(" PAGEREF ");
    expect(exportedXml).toContain("<w:bookmarkStart ");

    // 导出结果：字数与待填写数量取自导出件，页码待更新域并给出实测的更新步骤。
    await expect(history).toContainText(/字 · 待填写 \d+ 处 · 页码待更新域/);
    await expect(history).toContainText("不计标点、页眉页脚和域结果");
    await expect(history).toContainText("需在 WPS 更新域并核对");
    await expect(history).toContainText("「编辑 → 全选」后按 F9");

    // 先换模板，再切回已导出过的模板，打开操作必须指向本次选择。
    const stylePicker = page.getByLabel("样式模板", { exact: true });
    await stylePicker.selectOption("builtin-official-fangsong");
    await page.getByRole("button", { name: "导出 Word 草稿" }).click();
    await expect(history).toContainText("政府采购通用 · 仿宋三号");
    await stylePicker.selectOption("builtin-technical-standard");
    await page.getByRole("button", { name: "导出 Word 草稿" }).click();
    await expect(history).toContainText("技术标通用 · 宋体小四");
    await expect(history).toContainText(nameOnDisk!);

    // 导出件可用系统默认程序打开。
    const exportedPath = resolve(
      profile,
      "projects",
      directories[0],
      "exports",
      nameOnDisk!,
    );
    await finalApp.evaluate(({ shell }) => {
      shell.openPath = async (path: string) => {
        (process as unknown as { opened?: string }).opened = path;
        return "";
      };
    });
    expect(finalName).toBe(nameOnDisk!.replace("草稿", "定稿"));
    await page.getByText(/^导出历史 ·/).click();
    const openFinal = historyList.getByRole("button", {
      name: "打开 " + finalName,
    });
    await openFinal.click();
    await expect
      .poll(() =>
        finalApp.evaluate(
          () => (process as unknown as { opened?: string }).opened,
        ),
      )
      .toBe(
        resolve(
          dirname(exportedPath),
          "交付",
          finalName!.slice("技术标定稿-".length, -5),
          name + "技术标.docx",
        ),
      );
    await history.getByRole("button", { name: "打开文件" }).click();
    await expect
      .poll(() =>
        finalApp.evaluate(
          () => (process as unknown as { opened?: string }).opened,
        ),
      )
      .toBe(
        resolve(
          dirname(exportedPath),
          "交付",
          nameOnDisk!.slice("技术标草稿-".length, -5),
          name + "技术标（草稿）.docx",
        ),
      );
    await finalApp.evaluate(({ shell }) => {
      shell.openPath = async () => "没有关联的程序";
    });
    await openFinal.click();
    await expect(
      historyList
        .getByRole("listitem")
        .filter({ hasText: finalName })
        .getByRole("alert"),
    ).toContainText("系统默认程序无法打开该文件");
    await expect(history.getByRole("alert")).toHaveCount(0);
    await history.getByRole("button", { name: "打开文件" }).click();
    await expect(
      history.getByText(
        "系统默认程序无法打开该文件，请到项目导出目录手动打开。",
      ),
    ).toBeVisible();

    await stylePicker.selectOption("builtin-official-fangsong");
    await openWriting();
    for (const label of [
      "本地规则草稿",
      "离线演练工具",
      "全文统计与一致性检查",
    ])
      await page.locator("summary").filter({ hasText: label }).click();
    await adopted.getByRole("button", { name: "Word 预览" }).click();
    const previewError = page.getByText("预览件已生成，但系统没能打开", {
      exact: false,
    });
    await expect(previewError).toBeVisible();
    const previewPath = (await previewError.innerText()).split("：").at(-1)!;
    expect(dirname(previewPath)).toBe(
      resolve(profile, "projects", directories[0], "previews"),
    );
    const previewZip = await JSZip.loadAsync(await readFile(previewPath));
    expect(await previewZip.file("word/styles.xml")!.async("string")).toContain(
      "仿宋",
    );
    await materialPanel.getByRole("button", { name: "查看材料" }).click();
    await materialPanel
      .getByRole("button", { name: "采用模型候选", exact: true })
      .click();
    const adoptModel = page.getByRole("dialog", { name: "采用模型候选" });
    await expect(adoptModel).toContainText("本节已有正文");
    await adoptModel.getByRole("button", { name: "确认采用" }).click();
    await expect(adopted).toContainText("模型候选：核对巡检记录");
    await expect(adopted).toContainText("synthetic-section");
    await expect(
      materialPanel.getByRole("button", { name: "此模型候选已采用" }),
    ).toBeDisabled();
    await adopted.getByRole("button", { name: "编辑正文" }).click();
    const modelEditor = page.getByRole("dialog", { name: "编辑已采用正文" });
    const modelMarkdown = modelEditor.getByRole("textbox", {
      name: "章节正文（Markdown）",
    });
    await modelMarkdown.fill("# 不受支持的标题");
    await modelEditor.getByRole("button", { name: "保存正文" }).click();
    await expect(modelEditor).toContainText("第 1 行");
    await modelMarkdown.fill(
      "人工核对模型草稿。\n\n表：复盘记录\n| 环节 | 记录 |\n| --- | --- |\n| 复盘 | 核对现场记录 |",
    );
    await modelEditor.getByRole("button", { name: "保存正文" }).click();
    await expect(modelEditor).toHaveCount(0);
    await expect(
      adopted.getByRole("table", { name: "复盘记录" }),
    ).toContainText("核对现场记录");
    await expect(materialPanel).toContainText("模型候选：核对巡检记录");
    await materialPanel.getByRole("button", { name: "收起材料" }).click();
    await plan
      .getByRole("button", { name: "编辑写作计划", exact: true })
      .click();
    await planEditor.getByLabel("目标字数").fill("900");
    await planEditor.getByRole("button", { name: "保存写作计划" }).click();
    await expect(adopted).toContainText("已采用正文待复核");
    await expect(adopted.getByRole("button", { name: "编辑正文" })).toHaveCount(
      0,
    );
    await candidate.getByRole("button", { name: "采用此候选" }).click();
    await expect(adopted).toContainText(
      "本项目服务期限：自开工通知之日起十二个月",
    );
    await rehearsal.getByRole("button", { name: "重新演练" }).click();
    await expect(rehearsal.getByLabel("离线候选预览")).toContainText(
      "计划篇幅：900 字。",
    );
    await adopted.getByRole("button", { name: "编辑正文" }).click();
    const editor = page.getByRole("dialog", { name: "编辑已采用正文" });
    const body = editor.getByRole("textbox", { name: "章节正文" });
    const saveBody = editor.getByRole("button", { name: "保存正文" });
    await expect(saveBody).toBeDisabled();
    await body.fill("   ");
    await expect(saveBody).toBeDisabled();
    await body.fill(
      "人工核对：服务期为十二个月。\n起算以开工通知为准。\n\n按月检查执行记录。",
    );
    await body.press("Escape");
    await expect(
      editor.getByRole("button", { name: "放弃修改" }),
    ).toBeVisible();
    await editor.getByRole("button", { name: "继续编辑" }).click();
    await expect(body).toHaveValue(/按月检查执行记录/);
    await saveBody.click();
    await expect(editor).toHaveCount(0);
    await expect(adopted.getByText("人工修订", { exact: true })).toBeVisible();
    await expect(adopted.getByText("原草稿依据")).toBeVisible();
    await expect(adopted.getByText("按月检查执行记录。")).toBeVisible();
    await expect(bodyLength).toContainText("正文 29 字");
    await expect(bodyLength).toContainText("计划 900 字");
    await expect(wordCount).toContainText("合计 29 字");
    await expect(consistency).toContainText("未发现冲突");
    await expect(
      candidate.getByText("本项目服务期限：自开工通知之日起十二个月"),
    ).toBeVisible();
    await openExport();
    await expect(stylePicker).toHaveValue("builtin-official-fangsong");
    // 保留非默认模板，验证重启后单项目选择仍生效。
    await page.getByRole("button", { name: "导出 Word 草稿" }).click();
    await expect(
      page.getByRole("button", { name: "当前草稿已保存" }),
    ).toBeDisabled();
    const editedName = await history
      .getByText(/^技术标草稿-.*[.]docx$/)
      .textContent();
    expect(editedName).not.toBe(nameOnDisk);
    const exportFolder = resolve(
      profile,
      "projects",
      directories[0],
      "exports",
    );
    const editedBuffer = await readFile(resolve(exportFolder, editedName!));
    const editedText = (await mammoth.extractRawText({ buffer: editedBuffer }))
      .value;
    expect(editedText).toContain("人工核对：服务期为十二个月。");
    expect(editedText).toContain("起算以开工通知为准。");
    expect(editedText).toContain("按月检查执行记录。");
    expect(editedText).not.toContain(
      "本项目服务期限：自开工通知之日起十二个月",
    );
    expect(await readFile(resolve(exportFolder, nameOnDisk!))).toEqual(buffer);

    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /招标解析/ })
      .click();
    await expect(
      page.getByRole("button", { name: "解析结果已确认" }),
    ).toBeDisabled();

    await expect(
      page.getByText("本标段按框架协议单独登记项目信息。"),
    ).toBeVisible();

    await page
      .getByRole("list", { name: "项目概述原文" })
      .getByRole("listitem")
      .filter({ hasText: "本标段负责城区管网日常维护。" })
      .getByRole("button", { name: /块 4/ })
      .click();
    await expect(page.locator('[data-ordinal="4"]')).toContainText(
      "本标段负责城区管网维护。",
    );

    const report = page
      .locator("dd")
      .filter({ hasText: "每月底提交经复核的巡检报告。" });
    await report.getByRole("button", { name: /块 6 · 行 2/ }).click();
    await expect(
      page.locator('[data-ordinal="6"] tr[aria-current="true"]'),
    ).toContainText("每月底提交巡检报告。");

    const revisedClauses = page.getByRole("list", { name: "响应文件要求条款" });
    await expect(revisedClauses.getByRole("listitem").first()).toContainText(
      "技术部分须附管网巡检目录。",
    );
    await revisedClauses
      .getByRole("listitem")
      .filter({ hasText: "附件应注明复核后的版本号。" })
      .getByRole("button", { name: /块 8 · 行 3/ })
      .click();
    await expect(
      page.locator('[data-ordinal="8"] tr[aria-current="true"]'),
    ).toContainText("附件应注明版本号。");

    const phone = page.locator("dd").filter({ hasText: "010-00000003" });
    await phone.getByRole("button", { name: /块 7 · 行 3/ }).click();
    await expect(
      page.locator('[data-ordinal="7"] tr[aria-current="true"]'),
    ).toContainText("010-00000001");
    await steps.getByRole("button", { name: /目录/ }).click();
    await page.getByText(/从招标原文选章/).click();
    const first = candidates.getByRole("checkbox", { name: "巡检实施方案" });
    await expect(first).not.toBeChecked();
    const clockTime = Date.now();
    await page.clock.install({ time: clockTime });
    await page.clock.pauseAt(clockTime + 1_000);
    await first.evaluate((input: HTMLInputElement) => input.click());
    expect(
      await page.evaluate(async () => {
        const [project] = await window.projects.list();
        return (await window.projects.readOutlineDraft(project.id))?.chapters
          .length;
      }),
    ).toBe(1);
  } finally {
    await finalApp.close();
  }
  const draftApp = await launch();
  try {
    const page = await draftApp.firstWindow();
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: name }).click();
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /目录/ })
      .click();
    await page.getByText(/从招标原文选章/).click();
    const candidates = page.getByRole("list", { name: "一级目录候选" });
    await expect(
      candidates.getByRole("checkbox", { name: "巡检实施方案" }),
    ).toBeChecked();
    await expect(
      candidates.getByRole("checkbox", { name: "应急修复方案" }),
    ).toBeChecked();
    await expect(
      page.getByText("草稿已保存 · 2 章", { exact: true }),
    ).toBeVisible();
    const otherApp = await launch();
    try {
      const other = await otherApp.firstWindow();
      await openProjectList(other);
      await other.getByRole("row").filter({ hasText: name }).click();
      await other
        .getByRole("navigation", { name: "主流程步骤" })
        .getByRole("button", { name: /目录/ })
        .click();
      await other.getByText(/从招标原文选章/).click();
      const otherCandidates = other.getByRole("list", { name: "一级目录候选" });
      const otherSecond = otherCandidates.getByRole("checkbox", {
        name: "应急修复方案",
      });
      await expect(otherSecond).toBeChecked();
      await candidates
        .getByRole("checkbox", { name: "巡检实施方案" })
        .uncheck();
      await expect(
        page.getByText("草稿已保存 · 1 章", { exact: true }),
      ).toBeVisible();
      await otherSecond.uncheck();
      await expect(
        other.getByRole("alert").filter({ hasText: "另一窗口已保存新草稿" }),
      ).toBeVisible();
      await expect(otherSecond).not.toBeChecked();
      await expect(
        other.getByRole("list", { name: "另一窗口已保存的选章" }),
      ).toContainText("应急修复方案");
      const didCancelClose = await otherApp.evaluate(
        ({ BrowserWindow, dialog }) =>
          new Promise<boolean>((resolve) => {
            const owner = BrowserWindow.getAllWindows()[0];
            const showMessageBoxSync = dialog.showMessageBoxSync;
            dialog.showMessageBoxSync = () => 0;
            owner.webContents.once("will-prevent-unload", () => {
              dialog.showMessageBoxSync = showMessageBoxSync;
              resolve(true);
            });
            owner.once("closed", () => resolve(false));
            owner.close();
          }),
      );
      expect(didCancelClose).toBe(true);
      await other.getByRole("button", { name: "采用已保存草稿" }).click();
      await expect(otherSecond).toBeChecked();
      await expect(
        otherCandidates.getByRole("checkbox", { name: "巡检实施方案" }),
      ).not.toBeChecked();
    } finally {
      await otherApp.close();
    }
    const basis = page.locator("section").filter({
      has: page.getByRole("heading", { name: "目录评分依据" }),
    });
    const chapter = basis.getByRole("combobox", {
      name: "管网维护方案的主响应章节",
    });
    await basis.getByText("查看全部评分依据").click();
    await expect(chapter.locator("option:checked")).toHaveText("应急修复方案");
    const confirmationStatus = page.getByRole("button", {
      name: "继续下一步",
    });
    await expect(confirmationStatus).toBeEnabled();
    const factFlow = page.getByRole("navigation", { name: "主流程步骤" });
    const facts = factFlow.getByRole("button", { name: /项目事实/ });
    await facts.click();
    await expect(page.getByText("服务期限已确认")).toBeVisible();
    const writing = factFlow.getByRole("button", { name: /写作与回填/ });
    await writing.click();
    const reopenedPlan = page.locator("section").filter({
      has: page.getByRole("heading", { name: "本章写作计划", exact: true }),
    });
    await expect(reopenedPlan).toContainText("按应急响应级别安排联络和复盘。");
    await expect(reopenedPlan).toContainText("900 字");
    const reopenedMaterials = page.locator("section").filter({
      has: page.getByRole("heading", { name: "AI 正文", exact: true }),
    });
    const showMaterials = () =>
      reopenedMaterials.getByRole("button", { name: "查看材料" }).click();
    await showMaterials();
    await expect(reopenedMaterials).toContainText(
      "按应急响应级别安排联络和复盘。",
    );
    await page.locator("summary").filter({ hasText: "离线演练工具" }).click();
    const reopenedRehearsal = page.locator("section").filter({
      has: page.getByRole("heading", { name: "单节离线演练", exact: true }),
    });
    await expect(reopenedRehearsal).toContainText("离线候选已保存");
    await expect(reopenedRehearsal).toContainText("计划篇幅：900 字。");
    await reopenedPlan
      .getByRole("button", { name: "编辑写作计划", exact: true })
      .click();
    const reopenedPlanEditor = page.getByRole("dialog", {
      name: "编辑本章写作计划",
    });
    await expect(reopenedPlanEditor.getByLabel("计划使用表格")).toBeChecked();
    await expect(
      reopenedPlanEditor.getByLabel("计划使用配图"),
    ).not.toBeChecked();
    await reopenedPlanEditor
      .getByRole("button", { name: "取消", exact: true })
      .click();
    await expect(page.getByText("人工修订", { exact: true })).toBeVisible();
    const reopenedLength = page.getByRole("group", { name: "正文字数" });
    await expect(reopenedLength).toContainText("正文 29 字");
    await expect(reopenedLength).toContainText("计划 900 字");
    // 字数调整的材料预览也展示当前正文，这里限定在已采用正文一节内核对。
    const reopenedBody = page.locator("section").filter({
      has: page.getByRole("heading", { name: "已采用正文", exact: true }),
    });
    await expect(reopenedBody.getByText("按月检查执行记录。")).toBeVisible();
    const exportPage = factFlow.getByRole("button", { name: /复核与导出/ });
    await exportPage.click();
    await expect(page.getByLabel("样式模板", { exact: true })).toHaveValue(
      "builtin-official-fangsong",
    );
    await expect(
      page.getByRole("button", { name: "当前草稿已保存" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "在文件夹中显示" }),
    ).toBeEnabled();
    await expect(page.getByRole("button", { name: "打开文件" })).toBeEnabled();

    await writing.click();
    const reopenedAdopted = page.locator("section").filter({
      has: page.getByRole("heading", { name: "已采用正文", exact: true }),
    });
    await page
      .locator("summary")
      .filter({ hasText: "全文统计与一致性检查" })
      .click();
    const reopenedConsistency = page.locator("section").filter({
      has: page.getByRole("heading", { name: "全文一致性", exact: true }),
    });
    await reopenedAdopted.getByRole("button", { name: "编辑正文" }).click();
    const conflictEditor = page.getByRole("dialog", { name: "编辑已采用正文" });
    await conflictEditor
      .getByRole("textbox", { name: "章节正文" })
      .fill("服务期限：二十四个月。\n\n按月检查执行记录。");
    await conflictEditor.getByRole("button", { name: "保存正文" }).click();
    await expect(conflictEditor).toHaveCount(0);
    await expect(reopenedConsistency).toContainText("1 处冲突");
    await expect(reopenedConsistency).toContainText(
      "台账：自开工通知之日起十二个月",
    );
    await expect(reopenedConsistency).toContainText("正文：二十四个月");
    await reopenedConsistency.getByRole("button", { name: /定位到/ }).click();
    await expect(
      page.getByLabel("写作章节").locator("option:checked"),
    ).toHaveText("应急修复方案");

    await factFlow.getByRole("button", { name: /目录/ }).click();

    await expect(basis.getByText("已覆盖 1 项")).toBeVisible();
    await page.getByText(/从招标原文选章/).click();
    await candidates.getByRole("checkbox", { name: "应急修复方案" }).uncheck();
    await candidates.getByRole("checkbox", { name: "巡检实施方案" }).check();
    await expect(
      page.getByText("草稿已保存 · 1 章", { exact: true }),
    ).toBeVisible();
    await expect(chapter.locator("option:checked")).toHaveText(
      "原章节已移出选章",
    );
    await expect(basis.getByText("待处理 1 项")).toBeVisible();
    await expect(page.getByText("目录有改动，确认后生效")).toBeVisible();
    await facts.click();
    await expect(page.getByText("服务期限已确认")).toBeVisible();
    await expect(page.getByText("已确认的服务期限待复核")).toHaveCount(0);
    await expect(writing).toContainText("待复核");
    await writing.click();
    await expect(page.getByText("已采用正文待复核")).toBeVisible();
    await expect(reopenedLength).toHaveCount(0);
    await expect(reopenedPlan).toContainText("旧计划待复核");
    await showMaterials();
    await expect(reopenedMaterials).toContainText(
      "目录或评分映射已变化，旧材料已隐藏。",
    );
    await expect(
      reopenedMaterials.getByRole("list", { name: "拟发送原文摘录" }),
    ).toHaveCount(0);
    await page.locator("summary").filter({ hasText: "离线演练工具" }).click();
    await expect(reopenedRehearsal).toContainText("旧演练待复核");
    await expect(
      reopenedRehearsal.getByRole("button", { name: "重新演练" }),
    ).toBeDisabled();
    await expect(
      reopenedRehearsal.getByRole("list", { name: "离线演练引用出处" }),
    ).toHaveCount(0);
    await expect(reopenedPlan).toContainText("按应急响应级别安排联络和复盘。");
    await expect(
      reopenedPlan.getByRole("button", { name: "按新依据复核计划" }),
    ).toHaveCount(0);

    const reviewEvidence = page.locator("section").filter({
      has: page.getByRole("heading", { name: "本章写作依据", exact: true }),
    });
    await expect(reviewEvidence).toContainText("目录或评分映射已变化");
    await expect(
      reviewEvidence.getByRole("button", { name: /块 [56]/ }),
    ).toHaveCount(0);
    await expect(page.getByText("按月检查执行记录。")).toBeVisible();
    await expect(page.getByRole("button", { name: "编辑正文" })).toHaveCount(0);
    await exportPage.click();
    await expect(page.getByText("历史版本 · 不代表当前正文")).toBeVisible();
    await expect(exportPage).toContainText("待复核");
    await expect(
      page.getByRole("button", { name: "导出 Word 草稿" }),
    ).toHaveCount(0);

    await expect(page.getByRole("button", { name: "采用此候选" })).toHaveCount(
      0,
    );

    await expect(
      page.getByRole("button", { name: "确认服务期限" }),
    ).toHaveCount(0);
    await factFlow.getByRole("button", { name: /目录/ }).click();

    await expect(
      page.getByRole("button", { name: "确认目录", exact: true }),
    ).toBeDisabled();
    await chapter.selectOption("not_applicable");
    await expect(
      page.getByRole("button", { name: "确认目录", exact: true }),
    ).toBeDisabled();
    await basis.getByLabel("不适用理由").fill("本次范围不含该项服务。");
    await basis.getByLabel("不适用理由").blur();
    await expect(basis.getByText(/不适用 1 项/)).toBeVisible();
    await page.getByText(/从招标原文选章/).click();
    await candidates.getByRole("checkbox", { name: "应急修复方案" }).check();
    await expect(
      page.getByText("草稿已保存 · 2 章", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "确认目录", exact: true }).click();
    await expect(confirmationStatus).toBeEnabled();
    await writing.click();
    await expect(reviewEvidence).toContainText("已确认服务期限");
    await facts.click();
    await expect(page.getByText("服务期限已确认")).toBeVisible();
    await writing.click();
    await page.getByLabel("写作章节").selectOption({ label: "巡检实施方案" });
    await expect(reviewEvidence).toContainText(
      "当前目录未将技术评分项映射到本章。",
    );
    await expect(reviewEvidence).not.toContainText("本次范围不含该项服务。");
    await page.getByLabel("写作章节").selectOption({ label: "应急修复方案" });
    await page.reload();
    await expect(
      page.getByLabel("写作章节").locator("option:checked"),
    ).toHaveText("应急修复方案");
    await showMaterials();
    await expect(reopenedMaterials).toContainText(
      "先按新依据复核并保存写作计划。",
    );
    await reopenedPlan
      .getByRole("button", { name: "按新依据复核计划" })
      .click();
    await expect(reopenedPlanEditor.getByLabel("写作重点")).toHaveValue(
      "按应急响应级别安排联络和复盘。",
    );
    await expect(reopenedPlanEditor.getByLabel("目标字数")).toHaveValue("900");
    await expect(reopenedPlanEditor.getByLabel("计划使用表格")).toBeChecked();
    await reopenedPlanEditor.getByText("查看本地建议").click();
    await expect(reopenedPlanEditor).toContainText("本章暂无适用评分映射");
    await reopenedPlanEditor
      .getByRole("button", { name: "保存写作计划" })
      .click();
    await expect(reopenedPlan).toContainText("写作计划已保存");
    await expect(reopenedMaterials).toContainText("本章没有适用的技术评分项。");
    await expect(
      reopenedMaterials
        .getByRole("list", { name: "拟发送原文摘录" })
        .getByRole("listitem"),
    ).toHaveCount(1);
    await expect(reopenedMaterials).not.toContainText(
      "覆盖巡检和应急修复得 12.5 分。",
    );
    await page.locator("summary").filter({ hasText: "离线演练工具" }).click();
    await expect(
      reopenedRehearsal.getByRole("button", { name: "重新演练" }),
    ).toBeEnabled();
    await expect(reopenedRehearsal).toContainText("旧演练待复核");
    await reopenedRehearsal.getByRole("button", { name: "重新演练" }).click();
    await expect(reopenedRehearsal).toContainText("离线候选已保存");
    await expect(reopenedRehearsal).toContainText(
      "本章当前没有适用的技术评分映射。",
    );
    await expect(reopenedPlan).toContainText("按应急响应级别安排联络和复盘。");
    await factFlow.getByRole("button", { name: /目录/ }).click();
    await page.reload();
    await basis.getByText("查看全部评分依据").click();
    await expect(basis.getByLabel("不适用理由")).toHaveValue(
      "本次范围不含该项服务。",
    );
    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /招标解析/ }).click();

    await page
      .locator("#analysis-techRequirements")
      .getByRole("button", { name: "编辑", exact: true })
      .click();
    const editor = page.getByRole("dialog", { name: "编辑技术评分要求" });
    await editor.getByLabel("评分项 1 · 分值").fill("14");
    await editor.getByRole("button", { name: "保存修改" }).click();
    await expect(
      page.getByRole("button", { name: "确认并进入目录编制" }),
    ).toBeEnabled();
    await steps.getByRole("button", { name: /目录/ }).click();
    await expect(page.getByText("旧草稿待复核", { exact: true })).toBeVisible();
    await expect(page.getByText("目录有改动，确认后生效")).toBeVisible();
    const previous = page.getByRole("list", { name: "旧草稿选章" });
    await expect(previous).toContainText("巡检实施方案");
    await expect(candidates).toHaveCount(0);

    await steps.getByRole("button", { name: /招标解析/ }).click();
    await page.getByRole("button", { name: "确认并进入目录编制" }).click();
    await expect(
      page.getByRole("heading", { name: "目录编制", exact: true }),
    ).toBeVisible();
    await steps.getByRole("button", { name: /目录/ }).click();
    await expect(previous).toContainText("巡检实施方案");
    await page.getByText(/从招标原文选章/).click();
    const options = candidates.getByRole("checkbox");
    await expect(options).toHaveCount(2);
    await expect(candidates.locator("input:checked")).toHaveCount(0);
    const replace = page.getByRole("button", { name: "保存并替换旧草稿" });
    await expect(replace).toBeDisabled();
    await candidates.getByRole("checkbox", { name: "巡检实施方案" }).check();
    await replace.click();
    await expect(
      page.getByText("草稿已保存 · 1 章", { exact: true }),
    ).toBeVisible();
    await expect(previous).toHaveCount(0);
    await expect(basis.getByText("待处理 1 项")).toBeVisible();
    await expect(basis.getByLabel("不适用理由")).toHaveCount(0);

    await steps.getByRole("button", { name: "导入招标文件" }).click();
    await page.getByRole("radio", { name: /第一标段/ }).check();
    await expect(
      page.getByRole("button", { name: "确认并开始智能解析" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "仅本地解析" }).click();
    await expect(
      page.getByRole("heading", { name: "招标解析", exact: true }),
    ).toBeVisible();
    await steps.getByRole("button", { name: /目录/ }).click();
    await expect(page.getByText("旧草稿待复核", { exact: true })).toBeVisible();
    await expect(previous).toContainText("巡检实施方案");
    await expect(previous).not.toContainText("应急修复方案");
    await expect(candidates).toHaveCount(0);
  } finally {
    await draftApp.close();
  }
});

test("自选保存位置新建项目，搬走后仍能从文件夹打开", async () => {
  const name = "自选位置测试";
  const location = test.info().outputPath("custom-location");
  const registryFile = join(
    test.info().outputPath("profile"),
    "config",
    "project-folders.json",
  );
  mkdirSync(location, { recursive: true });
  const readRegistry = () =>
    JSON.parse(readFileSync(registryFile, "utf8")) as {
      id: string;
      folder: string;
    }[];
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      });
    }, location);

    await page.getByRole("button", { name: "新建项目" }).first().click();
    const dialog = page.getByRole("dialog", { name: "新建投标项目" });
    await dialog.getByRole("textbox", { name: "项目名称" }).fill(name);
    await expect(dialog.getByLabel("保存位置")).toHaveValue(
      "应用数据目录 / projects",
    );
    await dialog.getByRole("button", { name: "选择…" }).click();
    await expect(dialog.getByLabel("保存位置")).toHaveValue(location);
    // 名称是受控输入，先确认已落到输入框再提交，避免运行慢时丢最后一个字符。
    await expect(dialog.getByRole("textbox", { name: "项目名称" })).toHaveValue(
      name,
    );
    await dialog.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    const [registered] = readRegistry();
    expect(registered.folder).toBe(join(location, registered.id));

    const moved = join(location, "搬走后的项目");
    renameSync(registered.folder, moved);
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      });
    }, moved);

    await openProjectList(page);
    await page.getByRole("button", { name: "打开项目文件夹" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    expect(readRegistry()[0].folder).toBe(moved);

    await openProjectList(page);
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      });
    }, location);
    await page.getByRole("button", { name: "打开项目文件夹" }).click();
    await expect(
      page.getByText("无法打开所选文件夹，请确认其中有本程序创建的项目。"),
    ).toBeVisible();
    expect(readRegistry()[0].folder).toBe(moved);
  } finally {
    await app.close();
  }
});

test("重启后恢复步骤内容的滚动位置", async () => {
  const name = "滚动恢复测试";
  const content = (page: Page) =>
    page.locator("div.bg-app > div.min-h-0.flex-1.overflow-auto");
  const shrink = (app: ElectronApplication) =>
    app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window.setMinimumSize(600, 300);
      window.setSize(900, 420);
    });

  const app = await launch();
  let offset: number | undefined;
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await app.evaluate(
      ({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: file,
        });
      },
      ["tender.docx", "lots.docx", "lot-scores.docx", "tender.xlsx"].map(
        (name) => resolve("resources/fixtures", name),
      ),
    );
    await page.getByRole("button", { name: "添加文件" }).click();
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: "tender.docx" })
        .getByText("已转换"),
    ).toBeVisible();

    await shrink(app);
    await expect
      .poll(() =>
        content(page).evaluate((node) => node.scrollHeight - node.clientHeight),
      )
      .toBeGreaterThan(0);
    offset = await content(page).evaluate((node) => {
      const room = Math.floor(node.scrollHeight - node.clientHeight);
      node.scrollTop = Math.max(1, Math.min(120, room));
      return Math.round(node.scrollTop);
    });
    await expect
      .poll(() =>
        page.evaluate(() =>
          Object.keys(localStorage)
            .filter((key) => key.startsWith("scroll:"))
            .map((key) => Number(localStorage.getItem(key))),
        ),
      )
      .toContain(offset);
  } finally {
    await app.close();
  }

  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await shrink(reopened);
    await expect
      .poll(() => content(page).evaluate((node) => Math.round(node.scrollTop)))
      .toBe(offset);
  } finally {
    await reopened.close();
  }
});

test("项目可归档和取消归档，状态在重开后保持", async () => {
  const name = "归档测试";
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.getByRole("button", { name: "创建项目" }).click();
    await openProjectList(page);

    const filters = page.getByRole("radiogroup", { name: "项目筛选" });
    const row = page.getByRole("row").filter({ hasText: name });
    await row.getByRole("button", { name: "更多操作" }).click();
    await page.getByRole("menuitem", { name: "归档" }).click();
    await expect(row).toHaveCount(0);

    await filters.getByRole("radio", { name: "已归档" }).click();
    await expect(row.getByText("已归档")).toBeVisible();
  } finally {
    await app.close();
  }

  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await openProjectList(page);
    const filters = page.getByRole("radiogroup", { name: "项目筛选" });
    await filters.getByRole("radio", { name: "已归档" }).click();
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row.getByText("已归档")).toBeVisible();
    await row.click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    await openProjectList(page);
    await filters.getByRole("radio", { name: "已归档" }).click();
    await row.getByRole("button", { name: "更多操作" }).click();
    await page.getByRole("menuitem", { name: "取消归档" }).click();
    await expect(row).toHaveCount(0);
    await filters.getByRole("radio", { name: "进行中" }).click();
    await expect(row.getByText("已归档")).toHaveCount(0);
  } finally {
    await reopened.close();
  }
});

test("移入回收站需二次确认，移回项目目录后可以重新打开", async () => {
  const name = "回收站测试";
  const profile = test.info().outputPath("profile");
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.getByRole("button", { name: "创建项目" }).click();
    await openProjectList(page);

    const row = page.getByRole("row").filter({ hasText: name });
    const dialog = page.getByRole("dialog", { name: "移入回收站" });
    await row.getByRole("button", { name: "更多操作" }).click();
    await page.getByRole("menuitem", { name: "移入回收站" }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(row).toHaveCount(1);

    await row.getByRole("button", { name: "更多操作" }).click();
    await page.getByRole("menuitem", { name: "移入回收站" }).click();
    await dialog.getByRole("button", { name: "移入回收站" }).click();
    await expect(row).toHaveCount(0);
    await expect(page.getByText("还没有投标项目")).toBeVisible();
  } finally {
    await app.close();
  }

  const [trashed] = readdirSync(join(profile, "trash"));
  expect(existsSync(join(profile, "trash", trashed, "project.db"))).toBe(true);
  renameSync(
    join(profile, "trash", trashed),
    join(profile, "projects", trashed),
  );

  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toHaveCount(1);
    await row.click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  } finally {
    await reopened.close();
  }
});

test("项目可重命名，名称在重开后保持", async () => {
  const name = "重命名前";
  const renamed = "重命名后";
  const profile = test.info().outputPath("profile");
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.getByRole("button", { name: "创建项目" }).click();
    await openProjectList(page);

    await page
      .getByRole("row")
      .filter({ hasText: name })
      .getByRole("button", { name: "更多操作" })
      .click();
    await page.getByRole("menuitem", { name: "重命名" }).click();
    const dialog = page.getByRole("dialog", { name: "重命名项目" });
    await expect(dialog.getByRole("button", { name: "保存" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "项目名称" }).fill(renamed);
    await dialog.getByRole("button", { name: "保存" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("row").filter({ hasText: renamed }),
    ).toHaveCount(1);
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(
      0,
    );
  } finally {
    await app.close();
  }

  const [id] = readdirSync(join(profile, "projects"));
  expect(
    JSON.parse(
      readFileSync(join(profile, "projects", id, "manifest.json"), "utf8"),
    ) as { id: string; name: string },
  ).toEqual({ id, name: renamed, mode: "technical" });

  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await openProjectList(page);
    await expect(
      page.getByRole("row").filter({ hasText: renamed }),
    ).toHaveCount(1);
  } finally {
    await reopened.close();
  }
});

test("应用内复制项目，副本换编号后可独立打开", async () => {
  const name = "复制测试";
  const copyName = `${name} 副本`;
  const profile = test.info().outputPath("profile");
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.getByRole("button", { name: "创建项目" }).click();
    await openProjectList(page);

    await page
      .getByRole("row")
      .filter({ hasText: name })
      .getByRole("button", { name: "更多操作" })
      .click();
    await page.getByRole("menuitem", { name: "复制项目" }).click();
    const dialog = page.getByRole("dialog", { name: "复制项目" });
    await expect(dialog.getByLabel("保存位置")).toHaveValue(
      "应用数据目录 / projects",
    );
    await dialog.getByRole("button", { name: "复制项目" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole("row").filter({ hasText: copyName }),
    ).toHaveCount(1);
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(
      2,
    );
  } finally {
    await app.close();
  }

  expect(readdirSync(join(profile, "projects"))).toHaveLength(2);

  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: copyName }).click();
    await expect(
      page.getByRole("heading", { name: copyName, exact: true }),
    ).toBeVisible();
  } finally {
    await reopened.close();
  }
});

test("手工复制的文件夹编号重复时提示，并作为副本打开", async () => {
  const name = "手工副本源";
  const copyName = `${name} 副本`;
  const profile = test.info().outputPath("profile");
  const manual = test.info().outputPath("手工副本");
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.getByRole("button", { name: "创建项目" }).click();
  } finally {
    await app.close();
  }

  const [id] = readdirSync(join(profile, "projects"));
  cpSync(join(profile, "projects", id), manual, { recursive: true });

  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await openProjectList(page);
    await reopened.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [folder],
      });
    }, manual);
    await page.getByRole("button", { name: "打开项目文件夹" }).click();
    const dialog = page.getByRole("dialog", { name: "项目编号重复" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "作为副本打开" }).click();
    await expect(
      page.getByRole("heading", { name: copyName, exact: true }),
    ).toBeVisible();

    await openProjectList(page);
    await expect(
      page.getByRole("row").filter({ hasText: copyName }),
    ).toHaveCount(1);
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(
      2,
    );
  } finally {
    await reopened.close();
  }
});

test("补遗冲突由模型补充识别，逐条按材料复核后才并入对照清单", async () => {
  const name = "补遗识别测试";
  const received: { auth?: string; body: string }[] = [];
  const provider = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(Buffer.from(part));
    received.push({
      auth: request.headers.authorization,
      body: Buffer.concat(parts).toString("utf8"),
    });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        usage: { prompt_tokens: 17, completion_tokens: 11 },
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                items: [
                  {
                    addendumId: "addendum-1",
                    kind: "modify",
                    originalId: "original-2",
                  },
                  {
                    addendumId: "addendum-2",
                    kind: "add",
                    originalId: null,
                  },
                ],
              }),
            },
          },
        ],
      }),
    );
  });
  provider.listen({ host: "127.0.0.1", port: 0 });
  await once(provider, "listening");

  const app = await launch();
  try {
    const address = provider.address();
    if (!address || typeof address === "string")
      throw new Error("模型测试服务未启动");
    const baseUrl = `http://127.0.0.1:${address.port}/v1`;
    const page = await app.firstWindow();
    // 先保存模型配置，识别面板挂载时读到的就是当前修订。
    const saved = await page.evaluate(async (baseUrl) => {
      const config = await window.settings.readTextModel();
      if (config.status === "unreadable") throw new Error("模型配置应可读取");
      return window.settings.saveTextModel({
        expectedRevision: config.revision,
        model: {
          baseUrl,
          model: "synthetic-conflict",
          jsonMode: true,
          timeoutMs: 5_000,
        },
        apiKey: "model-fixture-key",
      });
    }, baseUrl);
    expect(saved.status).toBe("saved");

    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    const add = page.getByRole("button", { name: "添加文件" });
    for (const file of ["tender.docx", "lots.docx"]) {
      await app.evaluate(
        ({ dialog }, path) => {
          dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [path],
          });
        },
        resolve("resources/fixtures", file),
      );
      await add.click();
      await expect(
        page.getByRole("row").filter({ hasText: file }).getByText("已转换"),
      ).toBeVisible();
    }
    await page.getByLabel("lots.docx的文件角色").selectOption("addendum");
    await expect(
      page.getByText("文件角色已更新，已锁定的工作范围需重新确认。"),
    ).toBeVisible();

    const panel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "AI 补充识别", exact: true }),
    });
    await page.getByText(/查看对照与识别选项/).click();
    const conflicts = page.locator("section").filter({
      has: page.getByRole("heading", { name: "补遗与澄清对照" }),
    });
    // 本地规则认不出这两条补遗块，对照清单此时为空。
    await expect(conflicts).toContainText("当前没有需要确认的补遗或澄清条款。");
    await expect(panel).toContainText("尚有 2 条补遗块待识别");

    const recognize = panel.getByRole("button", { name: "识别补遗条款" });
    await recognize.click();
    const consent = page.getByRole("dialog", {
      name: "发送补遗与原文并识别条款",
    });
    await expect(consent).toContainText(baseUrl);
    await expect(consent).toContainText("待识别的补遗块");
    await expect(consent).toContainText("2 条");
    await expect(consent).toContainText("4 条");
    expect(received).toHaveLength(0);
    await consent.getByRole("button", { name: "返回核对" }).click();
    expect(received).toHaveLength(0);

    await recognize.click();
    await consent.getByRole("button", { name: "发送并识别" }).click();
    await expect(panel).toContainText("2 条模型识别");
    await expect(panel).toContainText("synthetic-conflict");
    await expect(conflicts.getByText("AI 识别")).toHaveCount(2);
    await expect(conflicts).toContainText("每周巡检主机。");
    await expect(conflicts).toContainText("每月检查管网。");
    await expect(
      conflicts.getByRole("button", { name: "tender.docx · 块 1" }),
    ).toBeVisible();

    expect(received).toHaveLength(1);
    expect(received[0].auth).toBe("Bearer model-fixture-key");
    const material = JSON.parse(
      JSON.parse(received[0].body).messages[1].content,
    );
    expect(material.addenda.map((item: { id: string }) => item.id)).toEqual([
      "addendum-1",
      "addendum-2",
    ]);
    // 只发送别名和正文，不发送文件名、真实块号和密钥。
    expect(received[0].body).not.toMatch(/docx|model-fixture-key/);
  } finally {
    await app.close();
    provider.closeAllConnections();
    provider.close();
  }
});

test("资料库企业信息保存后只回显脱敏值，重启后仍在并可清除", async () => {
  const creditCode = "91350100MA2XXXXX0129";
  const phone = "0591-87654321";
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();
    await expect(page.getByText("还没有企业信息")).toBeVisible();

    await page.getByRole("button", { name: "填写企业信息" }).click();
    const dialog = page.getByRole("dialog", { name: "企业基本信息" });
    const field = (name: string) =>
      dialog.getByRole("textbox", { name, exact: true });
    await expect(dialog).toBeVisible();
    await field("企业名称").fill("福建省二建建设集团有限公司");
    await field("法定代表人").fill("陈建国");
    await field("注册地址").fill("福建省福州市鼓楼区五四路 158 号");
    await field("联系人").fill("林晓峰");
    await field("统一社会信用代码").fill(creditCode);
    await field("联系电话").fill(phone);
    await dialog.getByRole("button", { name: "保存" }).click();
    await expect(dialog).toHaveCount(0);

    await expect(page.getByText("9135************0129")).toBeVisible();
    await expect(page.getByText("0591*****4321")).toBeVisible();
    await expect(page.getByText("6/9")).toBeVisible();
    // 原值只在主进程本机资料库里，界面拿不到。
    expect(await page.content()).not.toContain(creditCode);
    expect(await page.content()).not.toContain(phone);

    await page.getByRole("button", { name: "编辑" }).click();
    await expect(dialog).toBeVisible();
    await expect(field("统一社会信用代码")).toHaveAttribute(
      "placeholder",
      "当前 9135************0129，留空不修改",
    );
    await field("电子邮箱").fill("tender@fj2j.cn");
    await dialog
      .getByRole("group", { name: "联系电话" })
      .getByRole("button", { name: "清除" })
      .click();
    await dialog.getByRole("button", { name: "保存" }).click();
    await expect(dialog).toHaveCount(0);

    await expect(page.getByText("tend******j.cn")).toBeVisible();
    await expect(page.getByText("0591*****4321")).toHaveCount(0);
    // 留空的敏感字段保留原值。
    await expect(page.getByText("9135************0129")).toBeVisible();
  } finally {
    await app.close();
  }

  const reopened = await launch();
  try {
    const page = await reopened.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();
    await expect(page.getByText("9135************0129")).toBeVisible();
    await expect(page.getByText("tend******j.cn")).toBeVisible();
    await expect(page.getByText("0591*****4321")).toHaveCount(0);
    expect(await page.content()).not.toContain(creditCode);
  } finally {
    await reopened.close();
  }
});

test("资料库证件图片按内容去重，删除需二次确认且连同文件移除", async () => {
  const logo = resolve("resources/brand/logo-mark.png");
  const vertical = resolve("resources/brand/logo-vertical.png");
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();
    await page.getByRole("tab", { name: /证件图片/ }).click();
    await expect(page.getByText("还没有证件图片")).toBeVisible();

    const importing = page.getByRole("dialog", { name: "导入证件图片" });
    await page.getByRole("button", { name: "导入图片" }).click();
    await importing.getByLabel("分类").selectOption("资质证书");
    await importing.getByLabel("标签").fill("正本, 2026");
    await app.evaluate(
      ({ dialog }, paths) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: paths,
        });
      },
      [logo, vertical],
    );
    await importing.getByRole("button", { name: "选择文件并导入" }).click();
    await expect(importing).toHaveCount(0);
    await expect(page.getByText("已导入 2 张图片。")).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "logo-mark.png" }),
    ).toHaveCount(1);
    await expect(
      page.getByRole("row").filter({ hasText: "logo-vertical.png" }),
    ).toHaveCount(1);

    // 同一文件再导入一次：按内容哈希去重，不新增条目。
    await page.getByRole("button", { name: "导入图片" }).click();
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, logo);
    await importing.getByRole("button", { name: "选择文件并导入" }).click();
    await expect(
      page.getByText(
        "已导入 0 张图片；另有 1 张与已有图片内容相同，未重复导入。",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "logo-mark.png" }),
    ).toHaveCount(1);

    await page
      .getByRole("row")
      .filter({ hasText: "logo-mark.png" })
      .getByRole("button", { name: "删除" })
      .click();
    const confirm = page.getByRole("dialog", { name: "删除图片" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "删除" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(
      page.getByRole("row").filter({ hasText: "logo-mark.png" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("row").filter({ hasText: "logo-vertical.png" }),
    ).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test("资料库证书可新增、编辑并关联图片，被引用的图片不能直接删除", async () => {
  const logo = resolve("resources/brand/logo-mark.png");
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();

    // 先导入一张证件图片，供证书关联。
    await page.getByRole("tab", { name: /证件图片/ }).click();
    const importing = page.getByRole("dialog", { name: "导入证件图片" });
    await page.getByRole("button", { name: "导入图片" }).click();
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, logo);
    await importing.getByRole("button", { name: "选择文件并导入" }).click();
    await expect(importing).toHaveCount(0);
    await expect(page.getByText("已导入 1 张图片。")).toBeVisible();

    await page.getByRole("tab", { name: /资质证书/ }).click();
    await expect(page.getByText("还没有资质证书")).toBeVisible();
    await page.getByRole("button", { name: "新增证书" }).click();
    const editor = page.getByRole("dialog", { name: "新增证书" });
    await expect(editor).toBeVisible();
    await editor
      .getByRole("textbox", { name: "证书名称" })
      .fill("照明一级资质");
    await editor.getByRole("textbox", { name: "编号" }).fill("D235001");
    await editor
      .getByRole("textbox", { name: "发证机关" })
      .fill("福建省住房和城乡建设厅");
    await editor.getByLabel("有效期起").fill("2018-01-01");
    await editor.getByLabel("有效期止").fill("2020-06-30");
    await editor.getByRole("textbox", { name: "类别" }).fill("施工资质");
    await editor.getByRole("checkbox", { name: /logo-mark\.png/ }).check();
    await editor.getByRole("button", { name: "保存" }).click();
    await expect(editor).toHaveCount(0);

    const row = page.getByRole("row").filter({ hasText: "照明一级资质" });
    await expect(row).toHaveCount(1);
    await expect(row.getByText("D235001")).toBeVisible();
    // 截止日期早于今天时给出过期提醒。
    await expect(row.getByText("已过期")).toBeVisible();

    await row.getByRole("button", { name: "编辑" }).click();
    const editing = page.getByRole("dialog", { name: "编辑证书" });
    await expect(editing).toBeVisible();
    await expect(
      editing.getByRole("textbox", { name: "证书名称" }),
    ).toHaveValue("照明一级资质");
    // 起始日期晚于截止日期时拒绝保存，条目不变。
    await editing.getByLabel("有效期止").fill("2017-01-01");
    await editing.getByRole("button", { name: "保存" }).click();
    await expect(editing.getByRole("alert")).toHaveText(
      "有效期需为有效日期，且起始日期不晚于截止日期。",
    );
    await editing.getByRole("textbox", { name: "编号" }).fill("D235009");
    await editing.getByLabel("有效期止").fill("2028-06-30");
    await editing.getByRole("button", { name: "保存" }).click();
    await expect(editing).toHaveCount(0);
    await expect(row.getByText("D235009")).toBeVisible();
    await expect(row.getByText("已过期")).toHaveCount(0);

    // 证书引用图片后，图片不能直接删除。
    await page.getByRole("tab", { name: /证件图片/ }).click();
    const imageRow = page.getByRole("row").filter({ hasText: "logo-mark.png" });
    await expect(imageRow.getByText("1 处")).toBeVisible();
    await imageRow.getByRole("button", { name: "删除" }).click();
    const confirmImage = page.getByRole("dialog", { name: "删除图片" });
    await confirmImage.getByRole("button", { name: "删除" }).click();
    await expect(confirmImage).toHaveCount(0);
    await expect(
      page.getByText("该图片被 1 处资信条目引用，不能直接删除。"),
    ).toBeVisible();
    await expect(imageRow).toHaveCount(1);

    // 删除证书只解除引用，图片仍可单独删除。
    await page.getByRole("tab", { name: /资质证书/ }).click();
    await page
      .getByRole("row")
      .filter({ hasText: "照明一级资质" })
      .getByRole("button", { name: "删除" })
      .click();
    const confirmCertificate = page.getByRole("dialog", { name: "删除证书" });
    await expect(confirmCertificate).toBeVisible();
    await confirmCertificate.getByRole("button", { name: "删除" }).click();
    await expect(confirmCertificate).toHaveCount(0);
    await expect(page.getByText("还没有资质证书")).toBeVisible();

    await page.getByRole("tab", { name: /证件图片/ }).click();
    const released = page.getByRole("row").filter({ hasText: "logo-mark.png" });
    await expect(released.getByText("未引用")).toBeVisible();
    await released.getByRole("button", { name: "删除" }).click();
    const confirmReleased = page.getByRole("dialog", { name: "删除图片" });
    await confirmReleased.getByRole("button", { name: "删除" }).click();
    await expect(confirmReleased).toHaveCount(0);
    await expect(
      page.getByRole("row").filter({ hasText: "logo-mark.png" }),
    ).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("资料库员工敏感字段只回显脱敏值，关联照片后图片不能直接删除", async () => {
  const idCardNo = "350102199001012046";
  const phone = "13800132046";
  const logo = resolve("resources/brand/logo-mark.png");
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();

    await page.getByRole("tab", { name: /证件图片/ }).click();
    const importing = page.getByRole("dialog", { name: "导入证件图片" });
    await page.getByRole("button", { name: "导入图片" }).click();
    await importing.getByLabel("分类").selectOption("人员照片");
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, logo);
    await importing.getByRole("button", { name: "选择文件并导入" }).click();
    await expect(importing).toHaveCount(0);

    await page.getByRole("tab", { name: /员工/ }).click();
    await expect(page.getByText("还没有员工")).toBeVisible();
    await page.getByRole("button", { name: "新增员工" }).click();
    const editor = page.getByRole("dialog", { name: "新增员工" });
    await expect(editor).toBeVisible();
    await editor.getByRole("textbox", { name: "姓名" }).fill("张伟");
    await editor.getByRole("textbox", { name: "角色" }).fill("项目负责人");
    await editor
      .getByRole("textbox", { name: "职称" })
      .fill("电气工程高级工程师");
    await editor.getByRole("textbox", { name: "学历" }).fill("本科");
    await editor
      .getByRole("textbox", { name: "专业" })
      .fill("电气工程及其自动化");
    await editor.getByLabel("工作年限").fill("14");
    await editor
      .getByRole("textbox", { name: "证书" })
      .fill("一级建造师（机电）, 安全生产考核 B 证");
    await editor.getByLabel("照片").selectOption({ label: "logo-mark.png" });
    await editor.getByRole("textbox", { name: "证件号" }).fill(idCardNo);
    await editor.getByRole("textbox", { name: "联系电话" }).fill(phone);
    await editor.getByRole("button", { name: "保存" }).click();
    await expect(editor).toHaveCount(0);

    const row = page.getByRole("row").filter({ hasText: "张伟" });
    await expect(row.getByText("项目负责人")).toBeVisible();
    await expect(row.getByText("一级建造师（机电）")).toBeVisible();
    await expect(row.getByText("***********")).toBeVisible();
    // 原值只在主进程本机资料库里，界面拿不到。
    expect(await page.content()).not.toContain(idCardNo);
    expect(await page.content()).not.toContain(phone);

    await row.getByRole("button", { name: "编辑" }).click();
    const editing = page.getByRole("dialog", { name: "编辑员工" });
    await expect(
      editing.getByRole("textbox", { name: "证件号" }),
    ).toHaveAttribute("placeholder", "当前 3501**********2046，留空不修改");
    await editing
      .getByRole("group", { name: "联系电话" })
      .getByRole("button", { name: "清除" })
      .click();
    await editing.getByRole("button", { name: "保存" }).click();
    await expect(editing).toHaveCount(0);
    await expect(row.getByText("未填写")).toBeVisible();

    // 员工照片被引用时，图片不能直接删除。
    await page.getByRole("tab", { name: /证件图片/ }).click();
    const imageRow = page.getByRole("row").filter({ hasText: "logo-mark.png" });
    await expect(imageRow.getByText("1 处")).toBeVisible();
    await imageRow.getByRole("button", { name: "删除" }).click();
    const confirmImage = page.getByRole("dialog", { name: "删除图片" });
    await confirmImage.getByRole("button", { name: "删除" }).click();
    await expect(confirmImage).toHaveCount(0);
    await expect(
      page.getByText("该图片被 1 处资信条目引用，不能直接删除。"),
    ).toBeVisible();

    await page.getByRole("tab", { name: /员工/ }).click();
    await page
      .getByRole("row")
      .filter({ hasText: "张伟" })
      .getByRole("button", { name: "删除" })
      .click();
    const confirmEmployee = page.getByRole("dialog", { name: "删除员工" });
    await confirmEmployee.getByRole("button", { name: "删除" }).click();
    await expect(confirmEmployee).toHaveCount(0);
    await expect(page.getByText("还没有员工")).toBeVisible();
  } finally {
    await app.close();
  }
});

test("资料库业绩可按时间和金额筛选，证明图片被引用时不能直接删除", async () => {
  const logo = resolve("resources/brand/logo-mark.png");
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();

    await page.getByRole("tab", { name: /证件图片/ }).click();
    const importing = page.getByRole("dialog", { name: "导入证件图片" });
    await page.getByRole("button", { name: "导入图片" }).click();
    await importing.getByLabel("分类").selectOption("业绩证明");
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, logo);
    await importing.getByRole("button", { name: "选择文件并导入" }).click();
    await expect(importing).toHaveCount(0);

    await page.getByRole("tab", { name: /业绩/ }).click();
    await expect(page.getByText("还没有业绩")).toBeVisible();

    await page.getByRole("button", { name: "新增业绩" }).click();
    const editor = page.getByRole("dialog", { name: "新增业绩" });
    await expect(editor).toBeVisible();
    await editor.getByLabel("项目名称").fill("仓山区城市道路照明设施运维服务");
    await editor.getByLabel("客户").fill("福州市仓山区城市管理局");
    await editor.getByLabel(/合同金额/).fill("986");
    await editor.getByLabel("完成时间").fill("2025-03");
    await editor.getByLabel("承担角色").fill("总承包");
    await editor.getByRole("checkbox", { name: /logo-mark\.png/ }).check();
    await editor.getByRole("button", { name: "保存" }).click();
    await expect(editor).toHaveCount(0);

    await page.getByRole("button", { name: "新增业绩" }).click();
    const second = page.getByRole("dialog", { name: "新增业绩" });
    await second.getByLabel("项目名称").fill("闽侯县上街镇道路照明维护项目");
    await second.getByLabel("客户").fill("闽侯县上街镇人民政府");
    await second.getByLabel(/合同金额/).fill("318");
    await second.getByLabel("完成时间").fill("2023-06");
    await second.getByLabel("承担角色").fill("运维");
    await second.getByRole("button", { name: "保存" }).click();
    await expect(second).toHaveCount(0);

    const first = page
      .getByRole("row")
      .filter({ hasText: "仓山区城市道路照明设施运维服务" });
    const other = page
      .getByRole("row")
      .filter({ hasText: "闽侯县上街镇道路照明维护项目" });
    await expect(first.getByText("986")).toBeVisible();
    await expect(first.getByText("2025-03")).toBeVisible();
    await expect(other.getByText("318")).toBeVisible();

    await page.getByLabel("完成时间起").fill("2024-01");
    await expect(first).toHaveCount(1);
    await expect(other).toHaveCount(0);
    await page.getByRole("button", { name: "重置筛选" }).click();
    await expect(other).toHaveCount(1);

    await page.getByLabel(/金额下限/).fill("500");
    await expect(first).toHaveCount(1);
    await expect(other).toHaveCount(0);
    await page.getByRole("button", { name: "重置筛选" }).click();

    // 证明图片被引用时不能直接删除。
    await page.getByRole("tab", { name: /证件图片/ }).click();
    const imageRow = page.getByRole("row").filter({ hasText: "logo-mark.png" });
    await expect(imageRow.getByText("1 处")).toBeVisible();
    await imageRow.getByRole("button", { name: "删除" }).click();
    const confirmImage = page.getByRole("dialog", { name: "删除图片" });
    await confirmImage.getByRole("button", { name: "删除" }).click();
    await expect(confirmImage).toHaveCount(0);
    await expect(
      page.getByText("该图片被 1 处资信条目引用，不能直接删除。"),
    ).toBeVisible();

    // 删除业绩只解除引用，图片仍可再删除。
    await page.getByRole("tab", { name: /业绩/ }).click();
    await page
      .getByRole("row")
      .filter({ hasText: "仓山区城市道路照明设施运维服务" })
      .getByRole("button", { name: "删除" })
      .click();
    const confirmPerformance = page.getByRole("dialog", { name: "删除业绩" });
    await confirmPerformance.getByRole("button", { name: "删除" }).click();
    await expect(confirmPerformance).toHaveCount(0);

    await page.getByRole("tab", { name: /证件图片/ }).click();
    const released = page.getByRole("row").filter({ hasText: "logo-mark.png" });
    await expect(released.getByText("未引用")).toBeVisible();
    await released.getByRole("button", { name: "删除" }).click();
    const confirmReleased = page.getByRole("dialog", { name: "删除图片" });
    await confirmReleased.getByRole("button", { name: "删除" }).click();
    await expect(confirmReleased).toHaveCount(0);
    await expect(
      page.getByRole("row").filter({ hasText: "logo-mark.png" }),
    ).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("资料库员工可按角色筛选", async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();
    await page.getByRole("tab", { name: /员工/ }).click();
    await expect(page.getByText("还没有员工")).toBeVisible();

    for (const [name, role] of [
      ["张伟", "项目负责人"],
      ["李娜", "技术负责人"],
    ] as const) {
      await page.getByRole("button", { name: "新增员工" }).click();
      const editor = page.getByRole("dialog", { name: "新增员工" });
      await editor.getByRole("textbox", { name: "姓名" }).fill(name);
      await editor.getByRole("textbox", { name: "角色" }).fill(role);
      await editor.getByRole("button", { name: "保存" }).click();
      await expect(editor).toHaveCount(0);
    }

    const zhang = page.getByRole("row").filter({ hasText: "张伟" });
    const li = page.getByRole("row").filter({ hasText: "李娜" });
    await expect(zhang).toHaveCount(1);
    await expect(li).toHaveCount(1);

    await page.getByLabel("角色筛选").selectOption("项目负责人");
    await expect(zhang).toHaveCount(1);
    await expect(li).toHaveCount(0);

    await page.getByLabel("角色筛选").selectOption("技术负责人");
    await expect(zhang).toHaveCount(0);
    await expect(li).toHaveCount(1);

    await page.getByLabel("角色筛选").selectOption("");
    await expect(zhang).toHaveCount(1);
    await expect(li).toHaveCount(1);
  } finally {
    await app.close();
  }
});

test("项目事实按资格要求从资信库选人，写入人员事实并在员工删除后进入待办", async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    const nav = page.getByRole("navigation", { name: "主导航" });
    await nav.getByRole("button", { name: "资料库" }).click();
    await page.getByRole("tab", { name: /员工/ }).click();
    for (const employee of [
      {
        name: "张伟",
        role: "项目负责人",
        title: "电气工程高级工程师",
        years: "14",
        certificates: "一级建造师（机电）",
      },
      {
        name: "李娜",
        role: "技术负责人",
        title: "工程师",
        years: "3",
        certificates: "",
      },
    ]) {
      await page.getByRole("button", { name: "新增员工" }).click();
      const editor = page.getByRole("dialog", { name: "新增员工" });
      await editor.getByRole("textbox", { name: "姓名" }).fill(employee.name);
      await editor.getByRole("textbox", { name: "角色" }).fill(employee.role);
      await editor.getByRole("textbox", { name: "职称" }).fill(employee.title);
      await editor.getByLabel("工作年限").fill(employee.years);
      await editor
        .getByRole("textbox", { name: "证书" })
        .fill(employee.certificates);
      await editor.getByRole("button", { name: "保存" }).click();
      await expect(editor).toHaveCount(0);
    }

    await nav.getByRole("button", { name: "投标项目" }).click();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const creating = page.getByRole("dialog");
    await creating
      .getByRole("textbox", { name: "项目名称" })
      .fill("人员选择测试");
    await creating.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name: "人员选择测试", exact: true }),
    ).toBeVisible();

    const flow = page.getByRole("navigation", { name: "主流程步骤" });
    await flow.getByRole("button", { name: /项目事实/ }).click();
    const people = page.locator("section").filter({
      has: page.getByRole("heading", { name: "人员选择", exact: true }),
    });
    const factSheet = page.locator("section").filter({
      has: page.getByRole("heading", { name: "事实表", exact: true }),
    });
    const todos = page.getByRole("tab", { name: /待办/ });
    await expect(people.getByText("还没有人员要求")).toBeVisible();

    await people.getByRole("button", { name: "新增要求" }).click();
    const requirement = page.getByRole("dialog", { name: "新增人员要求" });
    await requirement.getByRole("textbox", { name: "角色" }).fill("项目负责人");
    await requirement
      .getByRole("textbox", { name: /证书/ })
      .fill("一级建造师（机电）");
    await requirement
      .getByRole("textbox", { name: /职称关键字/ })
      .fill("高级工程师");
    await requirement.getByLabel("最低工作年限").fill("5");
    await requirement.getByRole("button", { name: "保存" }).click();
    await expect(requirement).toHaveCount(0);

    const row = people.getByRole("row").filter({ hasText: "项目负责人" });
    await expect(row.getByText("未选定")).toBeVisible();
    await expect(people.getByText("1 个角色尚未选定合格人员")).toBeVisible();
    await todos.click();
    await expect(page.getByText("项目负责人：尚未选定人员")).toBeVisible();

    // 不符合资格要求的员工不能选用，符合的可以。
    await row.getByRole("button", { name: "选择人员" }).click();
    const choosing = page.getByRole("dialog", { name: /选择人员/ });
    const unqualified = choosing
      .getByRole("listitem")
      .filter({ hasText: "李娜" });
    await expect(unqualified.getByText("不符合要求")).toBeVisible();
    await expect(
      unqualified.getByText("缺少证书：一级建造师（机电）"),
    ).toBeVisible();
    await expect(
      unqualified.getByRole("button", { name: "选用" }),
    ).toBeDisabled();
    const qualified = choosing
      .getByRole("listitem")
      .filter({ hasText: "张伟" });
    await expect(qualified.getByText("符合要求")).toBeVisible();
    await qualified.getByRole("button", { name: "选用" }).click();
    await expect(choosing).toHaveCount(0);

    await expect(row.getByText("张伟")).toBeVisible();
    await expect(row.getByText("已选定")).toBeVisible();
    await expect(
      factSheet.getByText("项目负责人姓名", { exact: true }),
    ).toBeVisible();
    await factSheet.getByRole("button", { name: "更多操作" }).click();
    expect(await fieldValues(factSheet, "事实名")).toContain("项目负责人姓名");
    expect(await fieldValues(factSheet, "统一口径")).toContain("张伟");
    expect(await fieldValues(factSheet, "统一口径")).toContain(
      "一级建造师（机电）",
    );
    // 人员待办消失；事实表已有条目但尚未确认，因此面板还留一条「待确认」（FR-PRJ-06）。
    await expect(page.getByText("项目负责人：尚未选定人员")).toHaveCount(0);
    await expect(
      page.getByTestId("bottom").getByText("项目事实待确认", { exact: true }),
    ).toBeVisible();

    // 员工从资信库删除后，角色不再有可用的真人，进入待办。
    await nav.getByRole("button", { name: "资料库" }).click();
    await page.getByRole("tab", { name: /员工/ }).click();
    await page
      .getByRole("row")
      .filter({ hasText: "张伟" })
      .getByRole("button", { name: "删除" })
      .click();
    const confirmEmployee = page.getByRole("dialog", { name: "删除员工" });
    await confirmEmployee.getByRole("button", { name: "删除" }).click();
    await expect(confirmEmployee).toHaveCount(0);

    await nav.getByRole("button", { name: "投标项目" }).click();
    await page.getByRole("row").filter({ hasText: "人员选择测试" }).click();
    await flow.getByRole("button", { name: /项目事实/ }).click();
    await expect(row.getByText("员工已删除")).toBeVisible();
    await expect(people.getByText("选中的员工已不在资信库")).toBeVisible();
    await todos.click();
    await expect(
      page.getByText("项目负责人：选中的员工已不在资信库"),
    ).toBeVisible();

    // 清除选择后人员事实一并移除，角色回到未选定。
    await row.getByRole("button", { name: "清除" }).click();
    await expect(row.getByText("未选定")).toBeVisible();
    await factSheet.getByRole("button", { name: "更多操作" }).click();
    expect(await fieldValues(factSheet, "事实名")).not.toContain(
      "项目负责人姓名",
    );
    await expect(page.getByText("项目负责人：尚未选定人员")).toBeVisible();
  } finally {
    await app.close();
  }
});

/**
 * 准备一个已确认目录和服务期限、已采用带配图正文的项目：文本模型指向 `baseUrl`，
 * 模型回复的正文带配图块；采用后配图登记为待生成资源。
 */
async function prepareFigureProject(
  app: ElectronApplication,
  page: Page,
  options: {
    baseUrl: string;
    figureMethods: ("mermaid" | "ai_image")[];
    figureQuota: number;
  },
): Promise<{ projectId: string; chapterId: string }> {
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, resolve("resources/fixtures/lot-scores.docx"));
  return page.evaluate(
    async ({ baseUrl, runId, figureMethods, figureQuota }) => {
      const config = await window.settings.readTextModel();
      if (config.status === "unreadable") throw new Error("模型配置应可读取");
      const saved = await window.settings.saveTextModel({
        expectedRevision: config.revision,
        model: {
          baseUrl,
          model: "synthetic-figure",
          jsonMode: true,
          timeoutMs: 10_000,
        },
        apiKey: "model-fixture-key",
      });
      if (saved.status !== "saved") throw new Error("模型配置保存失败");
      const project = await window.projects.create("配图渲染测试");
      const id = project.id;
      if (
        (await window.projects.importSource(id)).files[0]?.result !== "imported"
      )
        throw new Error("样本应导入成功");
      const [source] = await window.projects.sources(id);
      await window.projects.convertSource(id, source.id);
      const scope = await window.projects.scopes(id);
      await window.projects.confirmScope(
        id,
        scope.revision,
        scope.candidates[1].id,
      );
      const scopeVersion = await window.projects.confirmRange(
        id,
        (await window.projects.previewRange(id)).token,
      );
      await window.projects.runProjectInfo(id, scopeVersion);
      await window.projects.runProjectOverview(id, scopeVersion);
      await window.projects.runPurchaser(id, scopeVersion);
      await window.projects.runDelivery(id, scopeVersion);
      await window.projects.runResponseRequirements(id, scopeVersion);
      await window.projects.runTechnicalScores(id, scopeVersion);
      await window.projects.confirmAnalysis(id, {
        scopeVersion,
        versions: {
          projectInfo: 1,
          projectOverview: 1,
          partAInfo: 1,
          techRequirements: 1,
          deliveryAndServiceRequirements: 1,
          responseFileRequirements: 1,
        },
      });
      const scores = await window.projects.technicalScores(id);
      const [first, second] = await window.projects.outlineCandidates(
        id,
        scopeVersion,
        scores.confirmedAt!,
      );
      await window.projects.saveOutlineDraft(id, {
        scopeVersion,
        analysisConfirmedAt: scores.confirmedAt!,
        analysisRevision: scores.analysisRevision!,
        expectedVersion: 0,
        chapters: [first, second].map(({ id, title }) => ({
          id,
          title,
          contentMode: "ai",
          attribute: "general",
        })),
      });
      const mappings = (await window.projects.readOutlineScoreMappings(id))!;
      for (const item of mappings.items)
        await window.projects.saveOutlineScoreMapping(id, {
          basisKey: mappings.basisKey,
          scoreId: item.scoreId,
          decision: { kind: "chapter", chapterId: first.id },
        });
      await window.projects.confirmOutlineSelection(
        id,
        (await window.projects.readOutlineSelection(id)).review!.reviewKey,
      );
      const period = (await window.projects.readServicePeriod(id)).review;
      if (period.status !== "ready") throw new Error("样本服务期限应可确认");
      await window.projects.confirmServicePeriod(id, period.reviewKey);

      // 计划启用 Mermaid 配图；采用模型正文后，两块配图登记为待生成资源。
      const plan = await window.projects.readSectionPlan(id, first.id);
      if (plan.review.status !== "ready") throw new Error("样本计划应可起草");
      await window.projects.saveSectionPlan(id, first.id, {
        basisKey: plan.review.basisKey,
        expectedPlanId: null,
        plan: {
          ...plan.review.suggestion,
          wantsImage: true,
          figureMethods,
          figureQuota,
        },
      });
      const material = await window.projects.readSectionModelMaterial(
        id,
        first.id,
      );
      if (material.status !== "ready") throw new Error("样本材料应可准备");
      const generated = await window.projects.generateSectionModel(
        id,
        first.id,
        {
          runId,
          reviewKey: material.reviewKey,
          settingsRevision: saved.settings.revision,
        },
      );
      if (generated.status !== "stored" || generated.run.status !== "completed")
        throw new Error("模型候选应已落库");
      await window.projects.adoptSectionModel(id, first.id, {
        candidateId: runId,
        expectedBodyId: null,
      });
      return { projectId: id, chapterId: first.id };
    },
    { ...options, runId: randomUUID() },
  );
}

async function openFigureWriting(page: Page) {
  await page.reload();
  await openProjectList(page);
  await page.getByRole("row").filter({ hasText: "配图渲染测试" }).click();
  await page
    .getByRole("navigation", { name: "主流程步骤" })
    .getByRole("button", { name: /写作与回填/ })
    .click();
  return page.getByRole("region", { name: "本节配图" });
}

test("Mermaid 配图在本地渲染成 PNG，源码有误时记下原因并保留源码", async () => {
  test.setTimeout(120_000);
  // 模型回复里带两块配图：一块源码正确，一块源码有误。
  const figureBody = [
    "服务期限为十二个月。",
    "",
    "图：巡检路线示意",
    "生成：mermaid",
    "尺寸：wide",
    "适应：contain",
    "提示：graph TD; A[巡检]-->B[复核];",
    "",
    "图：未写完的流程",
    "生成：mermaid",
    "尺寸：square",
    "适应：contain",
    "提示：graph TD; A-->",
  ].join("\n");
  const provider = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        usage: { prompt_tokens: 17, completion_tokens: 11 },
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                format: "markdown",
                body: figureBody,
                citationIds: ["source-1"],
                factIds: [],
              }),
            },
          },
        ],
      }),
    );
  });
  provider.listen({ host: "127.0.0.1", port: 0 });
  await once(provider, "listening");
  const address = provider.address();
  if (!address || typeof address === "string")
    throw new Error("模型测试服务未启动");
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;

  const app = await launch();
  try {
    const page = await app.firstWindow();
    const { projectId, chapterId } = await prepareFigureProject(app, page, {
      baseUrl,
      figureMethods: ["mermaid"],
      figureQuota: 2,
    });

    const assets = await page.evaluate(
      ([id, nodeId]) => window.projects.listAssets(id, { nodeId }),
      [projectId, chapterId],
    );
    expect(assets).toHaveLength(2);
    const [good, broken] = assets;
    expect(assets.map(({ status }) => status)).toEqual(["pending", "pending"]);

    const panel = await openFigureWriting(page);
    const diagram = panel.getByRole("article", { name: "巡检路线示意" });
    await diagram.getByRole("button", { name: "本地渲染" }).click();
    await expect(diagram).toContainText("已就绪", { timeout: 30000 });
    const [rendered] = await page.evaluate(
      ([id, nodeId]) => window.projects.listAssets(id, { nodeId }),
      [projectId, chapterId],
    );
    expect(rendered).toMatchObject({
      id: good.id,
      status: "ready",
      format: "png",
      generationMode: "mermaid-local",
      failure: null,
    });
    // 按 3 倍像素落盘：按设计尺寸截取只会得到三分之一宽的图片。
    expect(rendered.width).toBeGreaterThan(400);
    expect(rendered.height).toBeGreaterThan(150);
    expect(rendered.sizeBytes).toBeGreaterThan(1_000);
    const file = readFileSync(
      join(
        test.info().outputPath("profile"),
        "projects",
        projectId,
        rendered.filePath!,
      ),
    );
    expect(file.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    expect(file.readUInt32BE(16)).toBe(rendered.width);
    expect(file.readUInt32BE(20)).toBe(rendered.height);

    const invalid = panel.getByRole("article", { name: "未写完的流程" });
    await invalid.getByRole("button", { name: "本地渲染" }).click();
    await expect(invalid).toContainText("生成失败", { timeout: 30000 });
    const [, failed] = await page.evaluate(
      ([id, nodeId]) => window.projects.listAssets(id, { nodeId }),
      [projectId, chapterId],
    );
    expect(failed).toMatchObject({
      id: broken.id,
      status: "failed",
      filePath: null,
      prompt: "graph TD; A-->",
    });
    expect(failed.failure).not.toContain("渲染页");
    expect(failed.failure!.length).toBeGreaterThan(0);
    await expect(invalid).toContainText(failed.failure!);

    await diagram.getByRole("button", { name: "删除图片" }).click();
    await page.getByRole("button", { name: "确认删除" }).click();
    await expect(diagram).toContainText("仍有 1 处引用");
    // 核对真实保存的 DOCX 嵌入正确的图，坏图只占位。
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /复核与导出/ })
      .click();
    await expect(page.getByText(/张配图不可用/).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "导出 Word 定稿" }),
    ).toHaveCount(0);
    await expect(page.getByText("定稿前须先处理这些缺项")).toBeVisible();
    await page.getByRole("button", { name: "批量处理缺图" }).click();
    const retry = page.getByRole("dialog", { name: "核对待生成配图" });
    await expect(retry).toContainText("未写完的流程");
    await expect(retry).not.toContainText("巡检路线示意");
    await retry.getByRole("button", { name: "确认生成 1 张" }).click();
    await expect(page.getByText(/未写完的流程 · /).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "打开章节", exact: true }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "保留缺项并导出草稿" }).click();
    await page.getByRole("button", { name: "检查 Word 成品" }).click();
    await expect(page.getByText(/归档件 · .*张表/)).toBeVisible({
      timeout: 20000,
    });
    // 文件名在「最近一次」卡片和「导出记录」里各出现一次，取排在前面的那次。
    const name = await page
      .getByText(/^技术标草稿-.*[.]docx$/)
      .first()
      .textContent();
    const zip = await JSZip.loadAsync(
      await readFile(
        join(
          test.info().outputPath("profile"),
          "projects",
          projectId,
          "exports",
          name!,
        ),
      ),
    );
    expect(
      (await zip.file(`word/media/${good.id}.png`)!.async("nodebuffer")).equals(
        file,
      ),
    ).toBe(true);
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml.match(/<w:drawing>/g)).toHaveLength(1);
    expect(xml.match(/【待填写：图片无法导出】/g)).toHaveLength(1);
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /写作与回填/ })
      .click();
    await app.evaluate(
      ({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [path],
        });
      },
      join(
        test.info().outputPath("profile"),
        "projects",
        projectId,
        rendered.filePath!,
      ),
    );
    await invalid.getByRole("button", { name: "替换图片" }).click();
    await expect(invalid).toContainText("本地替换");
    await expect(
      invalid.getByRole("button", { name: "查看图片" }),
    ).toBeEnabled();
    // 源码有误不影响渲染窗口。
    expect(
      await page.evaluate(
        ([id, assetId]) => window.projects.generateAsset(id, assetId),
        [projectId, good.id],
      ),
    ).toMatchObject({ status: "generated", asset: { id: good.id } });
  } finally {
    await app.close();
    provider.closeAllConnections();
    provider.close();
  }
});

test("AI 图片经正式桌面入口落盘，并出现在任务中心且可清理", async () => {
  test.setTimeout(120_000);
  const figureBody = [
    "服务期限为十二个月。",
    "",
    "图：厂区鸟瞰",
    "生成：ai_image",
    "尺寸：tall",
    "适应：cover",
    "提示：厂区鸟瞰，傍晚",
  ].join("\n");
  const imageRequests: { path?: string; auth?: string; body: string }[] = [];
  // 同一个本机服务同时充当文本模型和图像模型：文本回复带配图的正文，图像回复给出图片地址。
  const provider = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(Buffer.from(part));
    const address = provider.address();
    if (!address || typeof address === "string")
      throw new Error("模型测试服务未启动");
    if (request.url === "/image.png") {
      // 只含识别所需签名和 IHDR 的 PNG。
      const image = Buffer.alloc(24);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(image);
      image.write("IHDR", 12, "ascii");
      image.writeUInt32BE(1080, 16);
      image.writeUInt32BE(1920, 20);
      response.writeHead(200, { "content-type": "image/png" });
      response.end(image);
      return;
    }
    if (request.url === "/v1/images/generations") {
      imageRequests.push({
        path: request.url,
        auth: request.headers.authorization,
        body: Buffer.concat(parts).toString("utf8"),
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          data: [{ url: `http://127.0.0.1:${address.port}/image.png` }],
        }),
      );
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        usage: { prompt_tokens: 17, completion_tokens: 11 },
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                format: "markdown",
                body: figureBody,
                citationIds: ["source-1"],
                factIds: [],
              }),
            },
          },
        ],
      }),
    );
  });
  provider.listen({ host: "127.0.0.1", port: 0 });
  await once(provider, "listening");
  const address = provider.address();
  if (!address || typeof address === "string")
    throw new Error("模型测试服务未启动");
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;

  const app = await launch();
  try {
    const page = await app.firstWindow();
    const { projectId, chapterId } = await prepareFigureProject(app, page, {
      baseUrl,
      figureMethods: ["ai_image"],
      figureQuota: 1,
    });
    await page.evaluate(async (baseUrl) => {
      const config = await window.settings.readImageModel();
      if (config.status === "unreadable")
        throw new Error("图像模型配置应可读取");
      const saved = await window.settings.saveImageModel({
        expectedRevision: config.revision,
        model: {
          baseUrl,
          model: "synthetic-image",
          defaultSize: "wide",
          timeoutMs: 10_000,
          concurrency: 2,
        },
        apiKey: "image-fixture-key",
      });
      if (saved.status !== "saved") throw new Error("图像模型配置保存失败");
      return saved.settings.revision;
    }, baseUrl);

    const assets = await page.evaluate(
      ([id, nodeId]) => window.projects.listAssets(id, { nodeId }),
      [projectId, chapterId],
    );
    expect(assets).toMatchObject([
      { kind: "ai_image", status: "pending", prompt: "厂区鸟瞰，傍晚" },
    ]);
    const [asset] = assets;

    const panel = await openFigureWriting(page);
    const generate = panel.getByRole("button", { name: "生成 AI 图片" });
    await generate.click();
    const dialog = page.getByRole("dialog", { name: "确认生成 AI 图片" });
    await expect(dialog).toContainText(baseUrl);
    await expect(dialog).toContainText("厂区鸟瞰，傍晚");
    await expect(dialog).toContainText("synthetic-image · 1080x1920");
    await expect(dialog).not.toContainText("image-fixture-key");
    await dialog.getByRole("button", { name: "取消" }).click();
    expect(imageRequests).toHaveLength(0);
    await generate.click();
    await dialog.getByRole("button", { name: "确认发送并生成" }).click();
    await expect(panel).toContainText("已就绪");
    const [generated] = await page.evaluate(
      (id) => window.projects.listAssetImageTasks(id),
      projectId,
    );
    expect(generated).toMatchObject({
      assetId: asset.id,
      status: "completed",
      model: "synthetic-image",
      size: "1080x1920",
      output: { format: "png", width: 1080, height: 1920, sizeBytes: 24 },
    });
    expect(imageRequests).toHaveLength(1);
    expect(imageRequests[0]).toMatchObject({
      path: "/v1/images/generations",
      auth: "Bearer image-fixture-key",
    });
    expect(JSON.parse(imageRequests[0].body)).toMatchObject({
      model: "synthetic-image",
      prompt: "厂区鸟瞰，傍晚",
      size: "1080x1920",
    });

    const [stored] = await page.evaluate(
      ([id, nodeId]) => window.projects.listAssets(id, { nodeId }),
      [projectId, chapterId],
    );
    expect(stored).toMatchObject({
      id: asset.id,
      status: "ready",
      format: "png",
      width: 1080,
      height: 1920,
      generationMode: "synthetic-image",
      failure: null,
    });
    const file = readFileSync(
      join(
        test.info().outputPath("profile"),
        "projects",
        projectId,
        stored.filePath!,
      ),
    );
    expect(file.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );

    // 任务中心：图片生成记录可查看，清理后不再出现，资源本身不受影响。
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "任务中心" })
      .click();
    const row = page.getByRole("row").filter({ hasText: "AI 图片生成" });
    await expect(row).toContainText("已完成");
    await row.click();
    const detail = page.getByRole("complementary").filter({
      has: page.getByText("任务详情", { exact: true }),
    });
    await expect(detail).toContainText("厂区鸟瞰，傍晚");
    await expect(detail).toContainText("已生成 1080×1920 的 PNG（24 字节）。");
    await expect(detail).not.toContainText("image-fixture-key");

    await page.getByRole("button", { name: "清理已完成记录" }).click();
    await page.getByRole("button", { name: "清理", exact: true }).click();
    await expect(
      page.getByRole("row").filter({ hasText: "AI 图片生成" }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        (id) => window.projects.listAssetImageTasks(id),
        projectId,
      ),
    ).toMatchObject([{ assetId: asset.id, status: "completed" }]);
    expect(
      await page.evaluate(
        ([id, nodeId]) => window.projects.listAssets(id, { nodeId }),
        [projectId, chapterId],
      ),
    ).toMatchObject([{ id: asset.id, status: "ready" }]);
  } finally {
    await app.close();
    provider.closeAllConnections();
    provider.close();
  }
});

/** 写一份只含正文样式、页面设置和页脚页码的 Word 文件，供导入样式用。 */
async function writeStyleSourceDocx(path: string): Promise<void> {
  const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const r =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const zip = new JSZip();
  zip.file(
    "word/document.xml",
    `<w:document xmlns:w="${w}" xmlns:r="${r}"><w:body><w:p><w:r><w:t>正文</w:t></w:r></w:p><w:sectPr>` +
      '<w:footerReference w:type="default" r:id="rId2"/>' +
      '<w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="2098" w:right="1474" w:bottom="1984" w:left="1587"/>' +
      "</w:sectPr></w:body></w:document>",
  );
  zip.file(
    "word/_rels/document.xml.rels",
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId2" Target="footer1.xml"/></Relationships>',
  );
  zip.file(
    "word/styles.xml",
    `<w:styles xmlns:w="${w}">` +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
      '<w:pPr><w:spacing w:line="560" w:lineRule="exact"/><w:ind w:firstLineChars="200"/><w:jc w:val="both"/></w:pPr>' +
      '<w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="仿宋_GB2312"/><w:sz w:val="32"/></w:rPr></w:style>' +
      "</w:styles>",
  );
  zip.file(
    "word/footer1.xml",
    `<w:ftr xmlns:w="${w}"><w:p>` +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      "</w:p></w:ftr>",
  );
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, await zip.generateAsync({ type: "nodebuffer" }));
}

test("资料库知识文档可导入、检索、查看分块和删除", async () => {
  const source = test.info().outputPath("智慧照明.md");
  await writeFile(
    source,
    "# 智慧照明\n\n单灯控制器采用 NB-IoT 通信，支持远程调光。\n\n# 运维服务\n\n建立巡检和抢修队伍。\n",
  );
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();
    await page.getByRole("tab", { name: /知识库/ }).click();
    await page.getByLabel("知识导入分类").fill("技术方案");
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, source);
    await page.getByRole("button", { name: "导入知识库文档" }).click();
    await expect(
      page.getByText("已导入 1 份，重复 0 份，失败 0 份。"),
    ).toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "智慧照明" }),
    ).toHaveCount(1);

    await page.getByLabel("知识分类筛选").fill("产品资料");
    await expect(page.getByText("没有匹配的知识文档")).toBeVisible();
    await page.getByLabel("知识分类筛选").fill("技术方案");
    await expect(
      page.getByRole("row").filter({ hasText: "智慧照明" }),
    ).toHaveCount(1);
    await page.getByLabel("知识分类筛选").fill("");
    await page.getByLabel("搜索知识库").fill("远程调光");
    await expect(
      page.getByText("单灯控制器采用 NB-IoT 通信，支持远程调光。"),
    ).toBeVisible();
    await page.getByRole("button", { name: "查看" }).click();
    const detail = page.getByRole("dialog", { name: "智慧照明" });
    await expect(detail).toBeVisible();
    await expect(detail.getByText("第 3 行")).toBeVisible();
    await detail.getByRole("button", { name: "关闭" }).click();

    await page.getByLabel("搜索知识库").fill("");
    await page
      .getByRole("row")
      .filter({ hasText: "智慧照明" })
      .getByRole("button", { name: "删除" })
      .click();
    const confirm = page.getByRole("dialog", { name: "删除知识文档" });
    await confirm.getByRole("button", { name: "删除" }).click();
    await expect(page.getByText("还没有知识文档")).toBeVisible();
  } finally {
    await app.close();
  }
});

async function prepareWritingSample(
  app: ElectronApplication,
  page: Page,
  name: string,
) {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [path],
    });
  }, resolve("resources/fixtures/lot-scores.docx"));
  return page.evaluate(async (name) => {
    const project = await window.projects.create(name);
    const id = project.id;
    if (
      (await window.projects.importSource(id)).files[0]?.result !== "imported"
    )
      throw new Error("样本应导入成功");
    const [sourceFile] = await window.projects.sources(id);
    await window.projects.convertSource(id, sourceFile.id);
    const scope = await window.projects.scopes(id);
    await window.projects.confirmScope(
      id,
      scope.revision,
      scope.candidates[1].id,
    );
    const scopeVersion = await window.projects.confirmRange(
      id,
      (await window.projects.previewRange(id)).token,
    );
    await window.projects.runProjectInfo(id, scopeVersion);
    await window.projects.runProjectOverview(id, scopeVersion);
    await window.projects.runPurchaser(id, scopeVersion);
    await window.projects.runDelivery(id, scopeVersion);
    await window.projects.runResponseRequirements(id, scopeVersion);
    await window.projects.runTechnicalScores(id, scopeVersion);
    await window.projects.confirmAnalysis(id, {
      scopeVersion,
      versions: {
        projectInfo: 1,
        projectOverview: 1,
        partAInfo: 1,
        techRequirements: 1,
        deliveryAndServiceRequirements: 1,
        responseFileRequirements: 1,
      },
    });
    const scores = await window.projects.technicalScores(id);
    const [first, second] = await window.projects.outlineCandidates(
      id,
      scopeVersion,
      scores.confirmedAt!,
    );
    await window.projects.saveOutlineDraft(id, {
      scopeVersion,
      analysisConfirmedAt: scores.confirmedAt!,
      analysisRevision: scores.analysisRevision!,
      expectedVersion: 0,
      chapters: [first, second].map(({ id, title }) => ({
        id,
        title,
        contentMode: "ai",
        attribute: "general",
      })),
    });
    const mappings = (await window.projects.readOutlineScoreMappings(id))!;
    for (const item of mappings.items)
      await window.projects.saveOutlineScoreMapping(id, {
        basisKey: mappings.basisKey,
        scoreId: item.scoreId,
        decision: { kind: "chapter", chapterId: first.id },
      });
    await window.projects.confirmOutlineSelection(
      id,
      (await window.projects.readOutlineSelection(id)).review!.reviewKey,
    );
    const period = (await window.projects.readServicePeriod(id)).review;
    if (period.status !== "ready") throw new Error("样本服务期限应可确认");
    await window.projects.confirmServicePeriod(id, period.reviewKey);
    return { id, first };
  }, name);
}
test("写作计划可引用资料库知识，材料列出将发送的知识片段", async () => {
  const source = test.info().outputPath("巡检作业指导书.md");
  await writeFile(source, "# 巡检频次\n\n每日巡检一次，每周汇总巡检记录。\n");
  const app = await launch();
  const provider = createServer((_request, response) => {
    const content = JSON.stringify({
      groups: [
        {
          title: "企业信息",
          items: [
            {
              label: "投标人名称",
              category: "company",
              value: "测试照明工程有限公司",
              sourceKind: "credential",
              sourceNote: "企业名称",
              hardRequirement: false,
            },
            {
              label: "巡检主管",
              category: "person",
              value: null,
              sourceKind: "tender",
              sourceNote:
                "证书：巡检证；职称：工程师；最低年限：3；依据：巡检岗位",
              hardRequirement: false,
            },
          ],
        },
      ],
    });
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        choices: [{ finish_reason: "stop", message: { content } }],
      }),
    );
  });
  try {
    provider.listen({ host: "127.0.0.1", port: 0 });
    await once(provider, "listening");
    const address = provider.address();
    if (!address || typeof address === "string")
      throw new Error("本地模型测试服务未启动");
    const page = await app.firstWindow();
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [path],
      });
    }, source);
    const documentTitle = await page.evaluate(async () => {
      const imported = await window.library.importKnowledge({
        category: "技术方案",
      });
      if (imported.status !== "imported" || !imported.documents.length)
        throw new Error("样本知识应导入成功");
      return imported.documents[0].name;
    });

    const sample = await prepareWritingSample(app, page, "知识引用测试");
    await page.evaluate(
      async ({ title, id, first }) => {
        const documents = await window.library.listKnowledge();
        const document = documents.find((entry) => entry.name === title);
        if (!document) throw new Error("样本知识应可读取");
        if (
          (await window.library.addProjectKnowledge(id, document.id)).status !==
          "added"
        )
          throw new Error("知识应引用到项目");
        const plan = await window.projects.readSectionPlan(id, first.id);
        if (plan.review.status !== "ready") throw new Error("样本计划应可起草");
        await window.projects.saveSectionPlan(id, first.id, {
          basisKey: plan.review.basisKey,
          expectedPlanId: null,
          plan: plan.review.suggestion,
        });
      },
      { title: documentTitle, ...sample },
    );

    await page.reload();
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: "知识引用测试" }).click();
    await page.evaluate(async (baseUrl) => {
      const config = await window.settings.readTextModel();
      if (config.status !== "empty") throw new Error("模型配置应为空");
      await window.settings.saveTextModel({
        expectedRevision: config.revision,
        model: {
          baseUrl,
          model: "test-model",
          jsonMode: true,
          timeoutMs: 5000,
        },
        apiKey: "model-fixture-key",
      });
      await window.library.saveProfile({
        name: "测试照明工程有限公司",
        address: null,
        legalRepresentative: null,
        contactPerson: "仅供本地核对",
      });
    }, `http://127.0.0.1:${address.port}/v1`);
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /项目事实/ })
      .click();
    await page.getByRole("button", { name: "起草事实", exact: true }).click();
    const consent = page.getByRole("dialog", {
      name: "发送招标要求并起草事实",
    });
    await expect(consent).toContainText("测试照明工程有限公司");
    await expect(consent).not.toContainText("仅供本地核对");
    await expect(consent).toContainText("每日巡检一次，每周汇总巡检记录。");
    await consent.getByRole("button", { name: "发送并起草" }).click();
    await expect(page.getByLabel("投标人名称统一口径")).toHaveValue(
      "测试照明工程有限公司",
    );
    await expect(page.getByLabel("巡检主管统一口径")).toHaveCount(0);
    await page.getByRole("button", { name: "核对岗位要求" }).click();
    const roleDialog = page.getByRole("dialog", { name: "新增人员要求" });
    await expect(roleDialog.getByLabel("角色")).toHaveValue("巡检主管");
    await expect(roleDialog.getByLabel("最低工作年限")).toHaveValue("3");
    await roleDialog.getByRole("button", { name: "取消" }).click();
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /写作与回填/ })
      .click();
    const plan = page.locator("section").filter({
      has: page.getByRole("heading", { name: "本章写作计划", exact: true }),
    });
    await plan
      .getByRole("button", { name: "编辑写作计划", exact: true })
      .click();
    const editor = page.getByRole("dialog", { name: "编辑本章写作计划" });
    const knowledge = editor.getByRole("checkbox", {
      name: new RegExp(documentTitle),
    });
    await expect(knowledge).toBeChecked();
    await knowledge.uncheck();
    await expect(editor).toContainText("写作时可引用 0 / 8 篇");
    await knowledge.check();
    await expect(editor).toContainText("写作时可引用 1 / 8 篇");
    await editor.getByRole("button", { name: "保存写作计划" }).click();
    await expect(editor).toHaveCount(0);

    const materialPanel = page.locator("section").filter({
      has: page.getByRole("heading", { name: "AI 正文", exact: true }),
    });
    await materialPanel.getByRole("button", { name: "查看材料" }).click();
    await expect(materialPanel).toContainText("引用的知识片段");
    await expect(materialPanel).toContainText(
      "每日巡检一次，每周汇总巡检记录。",
    );
    await expect(materialPanel).not.toContainText("巡检作业指导书.md");
    await expect(materialPanel).toContainText("查看原件 · v1 · 第 3 行");
    await page.getByRole("tab", { name: "知识库" }).click();
    const references = page.getByRole("list", { name: "项目引用" });
    await expect(references).toContainText(documentTitle);
    await references.getByRole("button", { name: "移除" }).click();
    await expect(materialPanel).toContainText("已移出项目");
    await expect(materialPanel).not.toContainText("每日巡检一次");
    await plan.getByRole("button", { name: "按新依据复核计划" }).click();
    await expect(
      editor.getByRole("button", { name: "保存写作计划" }),
    ).toBeDisabled();
    await editor.getByRole("button", { name: "清除失效引用" }).click();
    await editor.getByRole("button", { name: "保存写作计划" }).click();
    await expect(plan).toContainText("写作计划已保存");
    await page.getByLabel("检索可引用知识").fill("每日巡检");
    await page
      .getByRole("list", { name: "检索结果" })
      .getByRole("button", { name: "引用" })
      .click();
    await expect(references).toContainText(documentTitle);
    await expect(materialPanel).not.toContainText("每日巡检一次");
    await plan.getByRole("button", { name: "编辑写作计划" }).click();
    await knowledge.check();
    await editor.getByRole("button", { name: "保存写作计划" }).click();
    await expect(editor).toHaveCount(0);
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();
    await page.getByRole("tab", { name: /知识库/ }).click();
    await page
      .getByRole("row")
      .filter({ hasText: documentTitle })
      .getByRole("button", { name: "删除" })
      .click();
    const confirm = page.getByRole("dialog", { name: "删除知识文档" });
    await expect(confirm).toContainText("知识引用测试");
    await expect(confirm).toContainText(/1 .+/);
    await confirm.getByRole("button", { name: "取消" }).click();
    await expect(
      page.getByRole("row").filter({ hasText: documentTitle }),
    ).toHaveCount(1);
  } finally {
    provider.closeAllConnections();
    provider.close();
    await app.close();
  }
});

test("资料库样式模板可新建、复制、编辑和删除，内置模板不可编辑", async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();
    await page.getByRole("tab", { name: /样式模板/ }).click();

    // 首次打开即有三套内置模板，且没有编辑和删除入口。
    const builtin = page
      .getByRole("article")
      .filter({ hasText: "技术标通用 · 宋体小四" });
    await expect(builtin).toHaveCount(1);
    await expect(
      builtin.getByText("正文 宋体 12 磅 · 1.5 倍行距"),
    ).toBeVisible();
    await expect(builtin.getByRole("button", { name: "编辑" })).toHaveCount(0);
    await expect(builtin.getByRole("button", { name: "删除" })).toHaveCount(0);

    // 新建从「技术标通用」出发；名称为空时不给保存。
    await page.getByRole("button", { name: "新建样式模板" }).click();
    const creating = page.getByRole("dialog", { name: "新建样式模板" });
    await creating.getByRole("button", { name: "保存" }).click();
    await expect(creating.getByText("请填写模板名称")).toBeVisible();
    await creating.getByLabel("模板名称").fill("城投专用样式");
    const body = creating
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "正文" }) });
    await body.getByLabel("字号（磅）").fill("14");
    await creating.getByLabel("正文起始页码").fill("");
    await creating.getByLabel("页脚页码").uncheck();
    await expect(creating.getByLabel("正文起始页码")).toBeDisabled();
    await creating.getByRole("button", { name: "保存" }).click();
    await expect(creating).toHaveCount(0);
    const custom = page
      .getByRole("article")
      .filter({ hasText: "城投专用样式" });
    await expect(
      custom.getByText("正文 宋体 14 磅 · 1.5 倍行距"),
    ).toBeVisible();

    // 编辑：行距改为固定值后，摘要与保存结果一致。
    await custom.getByRole("button", { name: "编辑" }).click();
    const editing = page.getByRole("dialog", { name: "编辑样式模板" });
    await expect(editing.getByLabel("模板名称")).toHaveValue("城投专用样式");
    const editingBody = editing
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "正文" }) });
    await editingBody.getByLabel("行距方式").selectOption("exact");
    await expect(editingBody.getByLabel("行距（磅）")).toHaveValue("21");
    await editingBody.getByLabel("行距（磅）").fill("22");
    await editing.getByRole("button", { name: "保存" }).click();
    await expect(editing).toHaveCount(0);
    await expect(
      custom.getByText("正文 宋体 14 磅 · 固定 22 磅"),
    ).toBeVisible();

    // 复制内置模板得到可编辑的自定义模板。
    await builtin.getByRole("button", { name: "复制" }).click();
    const copied = page
      .getByRole("article")
      .filter({ hasText: "技术标通用 · 宋体小四 副本" });
    await expect(copied).toHaveCount(1);
    await expect(copied.getByText("自定义")).toBeVisible();

    // 删除需二次确认。
    await copied.getByRole("button", { name: "删除" }).click();
    const confirm = page.getByRole("dialog", { name: "删除样式模板" });
    await expect(
      confirm.getByText("确认删除「技术标通用 · 宋体小四 副本」？"),
    ).toBeVisible();
    await confirm.getByRole("button", { name: "删除" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(copied).toHaveCount(0);
    await expect(custom).toHaveCount(1);

    // 从 Word 文件导入：读出的草稿进编辑对话框，核对后保存为自定义模板。
    const source = test.info().outputPath("城投格式.docx");
    await writeStyleSourceDocx(source);
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, source);
    await page.getByRole("button", { name: "导入 Word 样式" }).click();
    const importing = page.getByRole("dialog", { name: "导入 Word 样式" });
    await expect(importing.getByLabel("模板名称")).toHaveValue("城投格式");
    // 文档没有定义三级标题，界面提示哪些项目沿用了基准模板。
    await expect(importing.getByText("请核对导入的样式")).toBeVisible();
    await expect(
      importing.getByText("三级标题（文档未定义该样式）"),
    ).toBeVisible();
    const importingBody = importing
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "正文" }) });
    await expect(importingBody.getByLabel("中文字体")).toHaveValue(
      "仿宋_GB2312",
    );
    await expect(importingBody.getByLabel("行距（磅）")).toHaveValue("28");
    await importing.getByRole("button", { name: "保存" }).click();
    await expect(importing).toHaveCount(0);
    const imported = page.getByRole("article").filter({ hasText: "城投格式" });
    await expect(
      imported.getByText("正文 仿宋_GB2312 16 磅 · 固定 28 磅"),
    ).toBeVisible();
    await expect(imported.getByText("自定义")).toBeVisible();

    // 取消选择和读不出的文件都不打开对话框，后者给出原因。
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    });
    await page.getByRole("button", { name: "导入 Word 样式" }).click();
    await expect(
      page.getByRole("dialog", { name: "导入 Word 样式" }),
    ).toHaveCount(0);
    const broken = test.info().outputPath("损坏.docx");
    await writeFile(broken, "这不是 Word 文档");
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, broken);
    await page.getByRole("button", { name: "导入 Word 样式" }).click();
    await expect(
      page.getByText("无法读取所选文件，请确认它是未加密的 .docx 文档。"),
    ).toBeVisible();
    await expect(
      page.getByRole("dialog", { name: "导入 Word 样式" }),
    ).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("新建完整投标项目，切换模式后步骤集合随之变化", async () => {
  const name = "模式切换测试";
  const app = await launch();
  try {
    const page = await app.firstWindow();
    const steps = page.getByRole("navigation", { name: "主流程步骤" });

    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create.getByRole("textbox", { name: "项目名称" }).fill(name);
    await create.getByRole("radio", { name: /完整投标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    // 完整投标才有投标模板这一步；技术标没有。
    await expect(steps.getByRole("button", { name: /投标模板/ })).toBeVisible();

    await page.getByRole("button", { name: "切换模式" }).click();
    const switching = page.getByRole("dialog", { name: "切换工作模式" });
    await switching.getByRole("radio", { name: /独立技术标/ }).click();
    await expect(switching.getByText(/隐藏步骤：投标模板/)).toBeVisible();
    await switching.getByRole("button", { name: "确认切换" }).click();
    await expect(steps.getByRole("button", { name: /投标模板/ })).toHaveCount(
      0,
    );

    // 切回来时步骤状态保留，投标模板重新出现。
    await page.getByRole("button", { name: "切换模式" }).click();
    const back = page.getByRole("dialog", { name: "切换工作模式" });
    await back.getByRole("radio", { name: /完整投标/ }).click();
    await expect(back.getByText(/新增步骤：投标模板/)).toBeVisible();
    await back.getByRole("button", { name: "确认切换" }).click();
    await expect(steps.getByRole("button", { name: /投标模板/ })).toBeVisible();
  } finally {
    await app.close();
  }
});

/** 造一份含两个标题和一张表的商务底稿，供投标模板导入用。 */
async function writeTemplateDraft(
  path: string,
  labels: string[] = ["项目名称"],
  extraChapters: { heading: string; labels: string[] }[] = [],
): Promise<void> {
  const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const paragraph = (text: string, heading = false) =>
    `<w:p>${heading ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      "</Types>",
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      "</Relationships>",
  );
  zip.file(
    "word/_rels/document.xml.rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      "</Relationships>",
  );
  zip.file(
    "word/styles.xml",
    `<w:styles xmlns:w="${w}">` +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/></w:style>' +
      "</w:styles>",
  );
  zip.file(
    "word/document.xml",
    `<w:document xmlns:w="${w}"><w:body>` +
      paragraph("投标文件") +
      labels.map((label) => paragraph(`${label}：`)).join("") +
      paragraph("投标函", true) +
      paragraph("致：采购人") +
      paragraph("法定代表人身份证明", true) +
      `<w:tbl><w:tr><w:tc>${paragraph("姓名")}</w:tc><w:tc>${paragraph("职务")}</w:tc></w:tr></w:tbl>` +
      extraChapters
        .map(
          (chapter) =>
            paragraph(chapter.heading, true) +
            chapter.labels.map((label) => paragraph(`${label}：`)).join(""),
        )
        .join("") +
      "</w:body></w:document>",
  );
  await writeFile(path, await zip.generateAsync({ type: "nodebuffer" }));
}

test("完整投标可导入商务底稿并按标题切出章节范围", async () => {
  const name = "底稿导入测试";
  const draft = test.info().outputPath("商务底稿.docx");
  await writeTemplateDraft(draft);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create.getByRole("textbox", { name: "项目名称" }).fill(name);
    await create.getByRole("radio", { name: /完整投标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /投标模板/ }).click();
    await expect(page.getByText("还没有投标模板")).toBeVisible();

    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();

    // 封面与两个标题各成一章，章节表格里能看到原文和填写位置。
    await expect(
      page.getByRole("button", { name: "封面与前置", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("cell", { name: "投标函" })).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "法定代表人身份证明" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "更多操作", exact: true }).click();
    await expect(
      page.getByRole("menuitem", { name: "重新导入底稿" }),
    ).toBeVisible();

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "全部字段" }).click();
    // 导入时已按本地规则扫出「项目名称：」这类空位，重扫不会叠加。
    await expect(page.getByText("字段清单 1")).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "项目名称", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "更多操作", exact: true }).click();
    await page.getByRole("menuitem", { name: "重新扫描字段" }).click();
    await expect(page.getByText("字段清单 1")).toBeVisible();

    // 目录未确认时章节按独立编号；重启后模版仍在。
    await app.close();
    const reopened = await launch();
    try {
      const page2 = await reopened.firstWindow();
      await expect(
        page2.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await page2
        .getByRole("navigation", { name: "主流程步骤" })
        .getByRole("button", { name: /投标模板/ })
        .click();
      await expect(page2.getByRole("cell", { name: "投标函" })).toBeVisible();
    } finally {
      await reopened.close();
    }
  } finally {
    await app.close();
  }
});

test("完整投标用 AI 判定字段填法，建议写回后人工只需核对", async () => {
  const requests: string[] = [];
  const gate = responseGate();
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(Buffer.from(part));
    const body = Buffer.concat(parts).toString("utf8");
    requests.push(body);
    const material = JSON.parse(JSON.parse(body).messages[1].content) as {
      fields: { id: string; name: string }[];
    };
    await gate.promise;
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                fields: material.fields.map((field) => ({
                  id: field.id,
                  fillBy: "rule",
                  kind: "text",
                  required: true,
                  signature: false,
                  instruction: `填招标公告上的${field.name}`,
                })),
              }),
            },
          },
        ],
      }),
    );
  });
  server.listen({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("模拟模型服务未启动");

  const name = "AI 字段分类测试";
  const draft = test.info().outputPath("分类底稿.docx");
  await writeTemplateDraft(draft);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    // 先把文本模型指向本机模拟网关，再走真实分类链路。
    await page.getByRole("button", { name: "设置" }).click();
    const textModel = page.getByRole("region", { name: "文本模型" });
    await textModel
      .getByLabel("Base URL")
      .fill(`http://127.0.0.1:${address.port}/v1`);
    await textModel.getByLabel("模型名").fill("test-model");
    await textModel.getByLabel("API Key").fill("e2e-key");
    await textModel.getByRole("button", { name: "保存配置" }).click();
    await expect(textModel.getByLabel("API Key")).toHaveValue("");
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "投标项目" })
      .click();

    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create.getByRole("textbox", { name: "项目名称" }).fill(name);
    await create.getByRole("radio", { name: /完整投标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /投标模板/ }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await expect(page.getByText("字段清单 1")).toBeVisible();
    await expect(page.getByText("未分类")).toBeVisible();

    await page.getByRole("button", { name: "AI 分类" }).click();
    const confirm = page.getByRole("dialog", { name: "AI 判定字段填法" });
    await expect(confirm.getByText("将发送 1 个字段")).toBeVisible();
    await confirm.getByRole("button", { name: "发送给模型" }).click();

    await expect(
      page.getByRole("button", { name: "确认字段清单" }),
    ).toBeDisabled();
    await expect(page.getByRole("button", { name: "取消分类" })).toBeVisible();
    gate.resolve();
    await expect(page.getByText("AI 已分类")).toBeVisible();
    await expect(page.getByText("写回 1 个字段")).toBeVisible();
    await page.getByRole("button", { name: "全部字段" }).click();
    await expect(page.getByText("填招标公告上的项目名称")).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: "项目名称" });
    await expect(row.getByRole("cell", { name: "规则" })).toBeVisible();
    await expect(
      row.getByRole("cell", { name: "是", exact: true }),
    ).toBeVisible();

    // 请求里只有字段名、原句与章节标题，没有密钥或本机路径。
    expect(requests).toHaveLength(1);
    const sent = JSON.parse(requests[0]);
    expect(sent.messages[1].content).toContain("项目名称");
    expect(sent.messages[1].content).not.toContain("e2e-key");
    expect(sent.messages[1].content).not.toContain("/Users/");
  } finally {
    gate.resolve();
    await app.close();
    server.close();
  }
});

test("字段清单可核对、合并拆分、按章预览并确认，确认后回填入口才开放", async () => {
  const name = "字段清单核对测试";
  const draft = test.info().outputPath("核对底稿.docx");
  await writeTemplateDraft(draft, ["项目名称", "投标人名称", "项目编号"]);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create.getByRole("textbox", { name: "项目名称" }).fill(name);
    await create.getByRole("radio", { name: /完整投标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /投标模板/ }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await expect(page.getByText("字段清单 3")).toBeVisible();

    // 按章预览：三个字段都给出导出后的占位，不伪造值。
    await page.getByRole("button", { name: "预览" }).first().click();
    const preview = page.getByRole("dialog", { name: "章节效果预览" });
    await expect(
      preview.getByText(/项目名称：【待填写 · AI 出候选】/),
    ).toBeVisible();
    await expect(
      preview.getByText(/项目编号：【待填写 · AI 出候选】/),
    ).toBeVisible();
    await preview.getByRole("button", { name: "关闭" }).last().click();

    await page.getByRole("button", { name: "全部字段" }).click();
    // 人工只做判断题：改判填法、必填与说明。
    const firstRow = page.getByRole("row").filter({ hasText: "项目名称" });
    await firstRow.getByRole("button", { name: "改" }).click();
    const edit = page.getByRole("dialog", { name: "核对字段定义" });
    await edit.getByLabel("字段名称").fill("招标项目名称");
    await edit.getByLabel("填写方式").selectOption("rule");
    await edit.getByLabel("填写说明").fill("按招标公告填写");
    await edit.getByLabel("必填").check();
    await edit.getByRole("button", { name: "保存" }).click();
    const editedRow = page.getByRole("row").filter({ hasText: "招标项目名称" });
    await expect(editedRow.getByRole("cell", { name: "规则" })).toBeVisible();
    await expect(
      editedRow.getByRole("cell", { name: "是", exact: true }),
    ).toBeVisible();

    // 标记不适用须给理由，预览中原样显示。
    const secondRow = page.getByRole("row").filter({ hasText: "投标人名称" });
    await secondRow.getByRole("button", { name: "不适用" }).click();
    const na = page.getByRole("dialog", { name: "标记不适用" });
    await na.getByLabel("不适用的理由").fill("本项目不要求");
    await na.getByRole("button", { name: "标记不适用" }).click();
    await expect(
      secondRow.getByRole("cell", { name: "不适用", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "按章节", exact: true }).click();
    await page.getByRole("button", { name: "预览" }).first().click();
    await expect(
      page
        .getByRole("dialog", { name: "章节效果预览" })
        .getByText(/投标人名称：不适用（本项目不要求）/),
    ).toBeVisible();
    await page
      .getByRole("dialog", { name: "章节效果预览" })
      .getByRole("button", { name: "关闭" })
      .last()
      .click();

    await page.getByRole("button", { name: "全部字段" }).click();
    // 合并同义字段，再拆分回不同含义的字段。
    await page.getByRole("checkbox", { name: "选择 招标项目名称" }).check();
    await page.getByRole("checkbox", { name: "选择 项目编号" }).check();
    await page.getByRole("button", { name: "合并所选" }).click();
    const merge = page.getByRole("dialog", { name: "合并同义字段" });
    await merge.getByLabel("合并后的字段名").fill("项目标识");
    await merge.getByRole("button", { name: "合并" }).click();
    await expect(page.getByText("共用值")).toHaveCount(2);

    await page
      .getByRole("row")
      .filter({ hasText: "项目标识" })
      .first()
      .getByRole("button", { name: "拆分" })
      .click();
    const split = page.getByRole("dialog", { name: "拆分字段" });
    await split.getByLabel("拆分后的字段名").fill("项目名称,项目编号");
    await split.getByRole("button", { name: "拆分" }).click();
    await expect(page.getByText("字段清单 3")).toBeVisible();

    // 确认后步骤完成，编辑入口收起；撤销确认可继续核对。
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await expect(
      steps.getByRole("button", { name: /投标模板 已完成/ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "重新编辑" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "改" }).first(),
    ).toBeDisabled();
    await page.getByRole("button", { name: "重新编辑" }).click();
    await expect(
      page.getByRole("button", { name: "确认字段清单" }),
    ).toBeVisible();
  } finally {
    await app.close();
  }
});

test("商务回填由 AI 出候选，人工只在清单里兜底签章位", async () => {
  const requests: string[] = [];
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(Buffer.from(part));
    const body = Buffer.concat(parts).toString("utf8");
    requests.push(body);
    const material = JSON.parse(JSON.parse(body).messages[1].content) as {
      fields: { id: string; name: string }[];
    };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content: JSON.stringify({
                values: material.fields.map((field) => ({
                  id: field.id,
                  value: `模拟值-${field.name}`,
                })),
              }),
            },
          },
        ],
      }),
    );
  });
  server.listen({ host: "127.0.0.1", port: 0 });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("模拟模型服务未启动");

  const name = "商务回填测试";
  const draft = test.info().outputPath("回填底稿.docx");
  await writeTemplateDraft(draft, [
    "项目编号",
    "投标人名称",
    "致函单位",
    "盖章",
  ]);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "设置" }).click();
    const textModel = page.getByRole("region", { name: "文本模型" });
    await textModel
      .getByLabel("Base URL")
      .fill(`http://127.0.0.1:${address.port}/v1`);
    await textModel.getByLabel("模型名").fill("test-model");
    await textModel.getByLabel("API Key").fill("e2e-key");
    await textModel.getByRole("button", { name: "保存配置" }).click();
    await expect(textModel.getByLabel("API Key")).toHaveValue("");
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "投标项目" })
      .click();

    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create.getByRole("textbox", { name: "项目名称" }).fill(name);
    await create.getByRole("radio", { name: /完整投标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /投标模板/ }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await expect(page.getByText("字段清单 4")).toBeVisible();
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await expect(
      page.getByRole("region", { name: "商务回填状态" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "前往商务回填" }).click();
    await expect(
      page.getByRole("region", { name: "商务回填状态" }),
    ).toBeVisible();
    await expect(page.getByText("待回填")).toBeVisible();

    await page.getByRole("button", { name: "一键回填" }).click();
    const confirm = page.getByRole("dialog", { name: "AI 回填剩余字段" });
    await expect(confirm.getByText(/将发送 3 个字段/)).toBeVisible();
    await confirm.getByRole("button", { name: "发送给模型" }).click();
    const fillState = page.getByRole("region", { name: "商务回填状态" });
    await expect(fillState.getByText("AI 已回填")).toBeVisible();
    const reviewArea = page.getByRole("region", { name: "商务审核章节字段" });
    await expect(reviewArea.getByText("模拟值-致函单位")).toBeVisible();

    // 请求里只有字段与权威条目，没有密钥或本机路径。
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toContain("e2e-key");
    expect(requests[0]).not.toContain("/Users/");

    // 签章位不伪装成已填，人工在清单里兜底。
    await page.getByRole("button", { name: "签章 1", exact: true }).click();
    const manual = reviewArea;
    await expect(
      manual.getByText("签章位，需人工在原位盖章或签字"),
    ).toBeVisible();
    await manual.getByRole("button", { name: "改值" }).click();
    const override = page.getByRole("dialog", { name: "人工填入字段值" });
    await override.getByLabel("字段值").fill("已盖章");
    await override.getByRole("button", { name: "保存" }).click();
    await page.getByRole("button", { name: "按章", exact: true }).click();
    await expect(reviewArea.getByText("已盖章")).toBeVisible();

    await steps.getByRole("button", { name: /投标模板/ }).click();
    // 预览里能看到已填的值，而不是占位。
    await page.getByRole("button", { name: "预览" }).first().click();
    await expect(
      page
        .getByRole("dialog", { name: "章节效果预览" })
        .getByText(/致函单位：模拟值-致函单位/),
    ).toBeVisible();
  } finally {
    await app.close();
    server.close();
  }
});

test("商务审核按章分页，字段可编辑、可标不适用并跳转待处理", async () => {
  const name = "商务审核测试";
  const draft = test.info().outputPath("审核底稿.docx");
  await writeTemplateDraft(
    draft,
    ["项目编号", "投标人名称"],
    [{ heading: "投标函附录", labels: ["联系人", "盖章"] }],
  );
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create.getByRole("textbox", { name: "项目名称" }).fill(name);
    await create.getByRole("radio", { name: /完整投标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();

    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /投标模板/ }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await expect(page.getByText("字段清单 4")).toBeVisible();
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await expect(
      page.getByRole("region", { name: "商务回填状态" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "前往商务回填" }).click();

    await page.getByRole("button", { name: "按章", exact: true }).click();
    const chapters = page.getByRole("navigation", { name: "商务审核章节" });
    await expect(
      chapters.getByRole("button", { name: /封面与前置/ }),
    ).toContainText("已填 0、待处理 2");
    await expect(
      chapters.getByRole("button", { name: /投标函附录/ }),
    ).toContainText("已填 0、待处理 2");
    const fields = page.getByRole("region", { name: "商务审核章节字段" });
    // 默认停在第一个有待处理项的章节。
    await expect(fields.getByRole("row", { name: /项目编号/ })).toBeVisible();

    await page.getByRole("button", { name: "下一个待处理" }).click();
    await expect(fields.getByText("投标函附录 · 2 个字段")).toBeVisible();
    const contact = fields.getByRole("row", { name: /联系人/ });
    await contact.getByRole("button", { name: "改值" }).click();
    const edit = page.getByRole("dialog", { name: "人工填入字段值" });
    await edit.getByLabel("字段值").fill("李四");
    await edit.getByRole("button", { name: "保存" }).click();
    await expect(contact).toContainText("李四");

    const seal = fields.getByRole("row", { name: /盖章/ });
    await seal.getByRole("button", { name: "标不适用" }).click();
    const na = page.getByRole("dialog", { name: "标记不适用" });
    await na.getByLabel("不适用原因").fill("本项目不要求");
    await na.getByRole("button", { name: "确认" }).click();
    await expect(seal).toContainText("不适用：本项目不要求");
    await expect(
      chapters.getByRole("button", { name: /投标函附录/ }),
    ).toContainText("已填 1、待处理 0");

    // 只剩封面与前置有待处理项，跳回去而不是停在空章节。
    await page.getByRole("button", { name: "下一个待处理" }).click();
    await expect(fields.getByRole("row", { name: /项目编号/ })).toBeVisible();

    await chapters.getByRole("button", { name: /投标函附录/ }).click();
    await seal.getByRole("button", { name: "撤销不适用" }).click();
    await expect(
      chapters.getByRole("button", { name: /投标函附录/ }),
    ).toContainText("已填 1、待处理 1");
  } finally {
    await app.close();
  }
});

test("商务回填可生成带值的 Word 底稿，重复生成结果一致", async () => {
  const profile = test.info().outputPath("profile");
  const name = "回填导出测试";
  const draft = test.info().outputPath("回填导出底稿.docx");
  await writeTemplateDraft(draft, ["项目编号", "致函单位"]);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create.getByRole("textbox", { name: "项目名称" }).fill(name);
    await create.getByRole("radio", { name: /完整投标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /投标模板/ })
      .click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await expect(page.getByText("字段清单 2")).toBeVisible();
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await expect(
      page.getByRole("region", { name: "商务回填状态" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "前往商务回填" }).click();

    const fillState = page.getByRole("region", { name: "商务回填状态" });
    await page.getByRole("button", { name: "生成回填底稿" }).click();
    await expect(fillState.getByText("回填底稿已生成")).toBeVisible();
    await expect(fillState.getByText(/已写 0/)).toBeVisible();
    const projects = join(profile, "projects");
    const filled = readdirSync(projects)
      .map((dir) => join(projects, dir, "template", "v1", "filled.docx"))
      .find((path) => existsSync(path));
    expect(filled).toBeTruthy();
    const emptyDraft = readFileSync(filled!);
    const emptyZip = await JSZip.loadAsync(emptyDraft);
    expect(
      await emptyZip.file("word/document.xml")!.async("string"),
    ).not.toContain("福州市城投集团");

    // 人工在审核界面兜底一个值，再生成时值写进底稿对应段落。
    const fields = page.getByRole("region", {
      name: "商务审核章节字段",
    });
    await fields
      .getByRole("row", { name: /致函单位/ })
      .getByRole("button", { name: "改值" })
      .click();
    const edit = page.getByRole("dialog", { name: "人工填入字段值" });
    await edit.getByLabel("字段值").fill("福州市城投集团");
    await edit.getByRole("button", { name: "保存" }).click();
    await page.getByRole("button", { name: "生成回填底稿" }).click();
    await expect(fillState.getByText(/已写 1/)).toBeVisible();
    const second = readFileSync(filled!);
    const zip = await JSZip.loadAsync(second);
    expect(await zip.file("word/document.xml")!.async("string")).toContain(
      "福州市城投集团",
    );

    // 幂等：从空白底稿重跑，字节一致。
    await page.getByRole("button", { name: "生成回填底稿" }).click();
    expect(readFileSync(filled!).equals(second)).toBe(true);
  } finally {
    await app.close();
  }
});

test("独立商务标从写作和导出进入商务审核，字段更新后提示重新生成", async () => {
  const draft = test.info().outputPath("商务标.docx");
  await writeTemplateDraft(draft, ["备注"]);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create
      .getByRole("textbox", { name: "项目名称" })
      .fill("商务标步骤测试");
    await create.getByRole("radio", { name: /独立商务标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /写作与回填/ }).click();
    await expect(page.getByText(/请先在投标模板中导入/)).toBeVisible();
    await page.getByRole("button", { name: "前往投标模板" }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await expect(
      page.getByRole("region", { name: "商务回填状态" }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "前往商务回填" }).click();
    await expect(
      page.getByRole("region", { name: "商务回填状态" }),
    ).toBeVisible();
    await steps.getByRole("button", { name: /复核与导出/ }).click();
    await expect(page.getByText(/当前可生成商务回填底稿/)).toBeVisible();
    await page.getByRole("button", { name: "生成回填底稿" }).click();
    await expect(
      page.getByRole("button", { name: "打开回填底稿" }),
    ).toBeVisible();
    await app.evaluate(({ shell }) => {
      shell.openPath = async (path) => {
        (process as unknown as { opened?: string }).opened = path;
        return "";
      };
    });
    await page.getByRole("button", { name: "打开回填底稿" }).click();
    const opened = () =>
      app.evaluate(() => (process as unknown as { opened?: string }).opened);
    await expect.poll(opened).toContain("商务标步骤测试商务标（草稿）.docx");
    const path = await opened();
    expect(path).toContain(join("exports", "交付"));
    await writeFile(path!, "已人工编辑");
    await page.getByRole("button", { name: "生成回填底稿" }).click();
    await expect(
      page.getByRole("button", { name: "打开回填底稿" }),
    ).toBeVisible();
    expect(await readFile(path!, "utf8")).toBe("已人工编辑");
    await page.getByRole("button", { name: "改值", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "人工填入字段值" });
    await edit.getByLabel("字段值").fill("新备注");
    await edit.getByRole("button", { name: "保存" }).click();
    await expect(page.getByText(/字段已变化，请重新生成/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "打开回填底稿" }),
    ).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("报价由人工录数字，程序算合计大写并在差额或大小写不符时阻止确认", async () => {
  const draft = test.info().outputPath("报价底稿.docx");
  await writeTemplateDraft(draft, ["备注"]);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create
      .getByRole("textbox", { name: "项目名称" })
      .fill("报价核对测试");
    await create.getByRole("radio", { name: /独立商务标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /写作与回填/ }).click();
    await page.getByRole("button", { name: "前往投标模板" }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await steps.getByRole("button", { name: /写作与回填/ }).click();

    const pricing = page.getByRole("region", { name: "报价" });
    await expect(pricing).toBeVisible();
    await expect(pricing.getByText(/还没有报价分项，请先录入/)).toBeVisible();
    await expect(
      pricing.getByRole("button", { name: "确认报价" }),
    ).toBeDisabled();

    async function addItem(name: string, quantity: string, unitPrice: string) {
      await pricing.getByRole("button", { name: "新增分项" }).click();
      const dialog = page.getByRole("dialog", { name: "新增报价分项" });
      await dialog.getByLabel("分项名称").fill(name);
      await dialog.getByLabel("数量").fill(quantity);
      await dialog.getByLabel("单价").fill(unitPrice);
      await dialog.getByRole("button", { name: "保存" }).click();
      await expect(dialog).toHaveCount(0);
    }

    await pricing.getByRole("button", { name: "导入分项" }).click();
    const imported = page.getByRole("dialog", { name: "导入报价分项" });
    await imported
      .getByLabel("粘贴报价表")
      .fill("分项名称\t数量\t单价\n土石方\t12.5\t8");
    await expect(imported.getByText("100.00")).toBeVisible();
    await imported.getByRole("button", { name: "追加 1 项" }).click();
    await expect(pricing.getByText("壹佰元整")).toBeVisible();
    await addItem("运输", "3", "1.005");
    await expect(pricing.getByText("¥ 103.02")).toBeVisible();
    await expect(pricing.getByText("壹佰零叁元零贰分")).toBeVisible();

    await pricing.getByRole("button", { name: "核对信息" }).click();
    const check = page.getByRole("dialog", { name: "报价核对信息" });
    await check.getByLabel("申报总价").fill("1,03.02");
    await check.getByRole("button", { name: "保存" }).click();
    await expect(check.getByRole("alert")).toContainText("申报总价不是合法");
    await check.getByLabel("申报总价").fill("99");
    await check.getByLabel("样表大写金额").fill("贰佰元整");
    await check.getByRole("button", { name: "保存" }).click();
    await expect(pricing.getByText(/相差/)).toBeVisible();
    await expect(pricing.getByText(/大写金额与小写合计不一致/)).toBeVisible();
    await expect(
      pricing.getByRole("button", { name: "确认报价" }),
    ).toBeDisabled();

    await pricing.getByRole("button", { name: "核对信息" }).click();
    await check.getByLabel("申报总价").fill("103.02");
    await check.getByLabel("样表大写金额").fill("壹佰零叁元零贰分");
    await check.getByRole("button", { name: "保存" }).click();
    await expect(
      pricing.getByRole("button", { name: "确认报价" }),
    ).toBeEnabled();
    await pricing.getByRole("button", { name: "确认报价" }).click();
    await expect(pricing.getByText("已确认")).toBeVisible();

    // 改一个分项后确认自动撤销，避免留下过期的已确认报价。
    await pricing
      .getByRole("button", { name: "改", exact: true })
      .first()
      .click();
    const edit = page.getByRole("dialog", { name: "修改报价分项" });
    await edit.getByLabel("数量").fill("13");
    await edit.getByRole("button", { name: "保存" }).click();
    await expect(pricing.getByText("待确认")).toBeVisible();
    await expect(pricing.getByText("¥ 107.02")).toBeVisible();
  } finally {
    await app.close();
  }
});

test("规则表面板在字段确认后出现，独立商务标无技术目录时提醒人工核对商务表格", async () => {
  const draft = test.info().outputPath("规则表底稿.docx");
  await writeTemplateDraft(draft, ["备注"]);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create
      .getByRole("textbox", { name: "项目名称" })
      .fill("规则表入口测试");
    await create.getByRole("radio", { name: /独立商务标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /写作与回填/ }).click();
    await page.getByRole("button", { name: "前往投标模板" }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await steps.getByRole("button", { name: /写作与回填/ }).click();

    const rules = page.getByRole("region", { name: "规则表" });
    await expect(rules).toBeVisible();
    await expect(rules.getByText(/请先确认一级目录与评分映射/)).toHaveCount(0);
    await expect(rules.getByText(/尚未编制规则表/)).toHaveCount(0);
    await expect(rules.getByText(/不适用/)).toHaveCount(0);
    await expect(rules.getByText("待人工核对")).toBeVisible();
    await expect(rules.getByRole("status")).toContainText(
      "招标文件要求的商务表格请人工核对",
    );
    await expect(
      rules.getByRole("button", { name: "确认规则表" }),
    ).toBeDisabled();
  } finally {
    await app.close();
  }
});

test("拖拽导入同名 Word 和盖章 PDF，提示重复版本并隐藏无关选项", async () => {
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("拖拽测试");
    await page.getByRole("button", { name: "创建项目" }).click();
    const zone = page.getByRole("button", { name: "添加文件" });
    await expect(zone).toBeVisible();
    const pdf = test.info().outputPath("tender（盖章版）.pdf");
    cpSync(resolve("resources/fixtures/tender-text.pdf"), pdf);
    await page.evaluate(() => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.id = "drag-files";
      document.body.append(input);
    });
    await page
      .locator("#drag-files")
      .setInputFiles([
        resolve("resources/fixtures/tender.docx"),
        pdf,
        resolve("resources/fixtures/tender.xlsx"),
      ]);
    await zone.evaluate((el) => {
      const dataTransfer = new DataTransfer();
      for (const file of Array.from(
        (document.querySelector("#drag-files") as HTMLInputElement).files ?? [],
      ))
        dataTransfer.items.add(file);
      el.dispatchEvent(
        new DragEvent("drop", {
          dataTransfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    await expect(page.getByLabel("tender.xlsx的文件角色")).toHaveValue(
      "attachment",
    );
    await expect(page.getByText("可能是同一文件的不同版本")).toBeVisible();
    await expect(page.getByText("补遗与澄清对照")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "确认并开始本地解析" }),
    ).toBeEnabled();
  } finally {
    await app.close();
  }
});

test("自动提取格式章，按节确认不适用并进入项目事实", async () => {
  const draft = test.info().outputPath("招标原件.docx");
  await writeTemplateDraft(
    draft,
    [],
    [
      {
        heading: "第七章 投标文件格式",
        labels: [
          "项目名称",
          "二-1联合体协议（若有）",
          "牵头单位",
          "联合体成员",
        ],
      },
    ],
  );
  const zip = await JSZip.loadAsync(readFileSync(draft));
  zip.file(
    "word/document.xml",
    (await zip.file("word/document.xml")!.async("string")).replace(
      "联合体协议（若有）：",
      "联合体协议（若有）",
    ),
  );
  await writeFile(draft, await zip.generateAsync({ type: "nodebuffer" }));
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create
      .getByRole("textbox", { name: "项目名称" })
      .fill("自动提取测试");
    await create.getByRole("radio", { name: /完整投标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "添加文件" }).click();
    await expect(page.getByLabel("招标原件.docx的文件角色")).toBeVisible();
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /投标模板/ })
      .click();
    await expect(page.getByText(/已从招标原件提取格式章/)).toBeVisible();
    await page.getByRole("button", { name: "本节不适用" }).click();
    const dialog = page.getByRole("dialog", { name: "标记不适用" });
    await expect(dialog.getByText(/本节 2 处/)).toBeVisible();
    await dialog.getByRole("button", { name: "标记不适用" }).click();
    await expect(
      page.getByRole("cell", { name: /不适用.*恢复本节/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await page.getByRole("button", { name: "继续下一步" }).click();
    await expect(
      page.getByRole("heading", { name: "项目事实", exact: true }),
    ).toBeVisible();
  } finally {
    await app.close();
  }
});

test("全文生成自动准备计划、集中采用并逐项审稿", async () => {
  const app = await launch();
  const provider = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(Buffer.from(part));
    const payload = JSON.parse(Buffer.concat(parts).toString());
    const data = JSON.parse(payload.messages[1].content);
    const result = data.sections
      ? {
          status: "partial",
          score: null,
          quote: "巡检记录按日整理",
          gap: "建议补充巡检流程",
          impact: data.previousGap ? "已补充巡检安排" : undefined,
          fixes: [{ section: 0, line: 0, fill: "按计划登记" }],
        }
      : data.plan
        ? {
            format: "markdown",
            body: Array.from(
              { length: Math.ceil(data.plan.targetWords / 80) },
              () => "巡检记录按日整理。".repeat(10),
            ).join("\n\n"),
            citationIds: data.excerpts.map((e: { id: string }) => e.id),
            factIds: [],
            knowledgeIds: [],
          }
        : {
            items: data.criteria.map((_: unknown, index: number) => ({
              index,
              status: "partial",
              quote: "巡检记录按日整理",
              gap: "缺少检查周期",
              supplement: "每次巡检后整理问题清单。",
            })),
          };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify(result) },
          },
        ],
      }),
    );
  });
  try {
    provider.listen({ host: "127.0.0.1", port: 0 });
    await once(provider, "listening");
    const address = provider.address();
    if (!address || typeof address === "string")
      throw new Error("测试模型没有启动");
    const page = await app.firstWindow();
    const name = "全文批量采用";
    await prepareWritingSample(app, page, name);
    await page.evaluate(
      async (baseUrl) => {
        const config = await window.settings.readTextModel();
        if (config.status !== "empty") throw new Error("需空配置");
        await window.settings.saveTextModel({
          expectedRevision: config.revision,
          model: {
            baseUrl,
            model: "writing-test",
            jsonMode: true,
            timeoutMs: 5000,
          },
          apiKey: "test-writing-key",
        });
      },
      "http://127.0.0.1:" + address.port + "/v1",
    );
    await page.reload();
    await openProjectList(page);
    await page.getByRole("row").filter({ hasText: name }).click();
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /写作与回填/ })
      .click();
    await page.getByRole("button", { name: "生成全文", exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: "发送所选小节材料并批量生成候选",
    });
    await expect(dialog).toContainText("2 节 · 计划");
    await dialog.getByRole("button", { name: "发送并生成" }).click();
    await page.getByRole("button", { name: "批量采用 2 节" }).click();
    await page.getByRole("button", { name: "确认采用 2 节" }).click();
    await expect(page.getByText(/已采用 2\/2 节 · 正文/)).toBeVisible();
    await page.getByRole("button", { name: "编辑正文", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "编辑已采用正文" });
    await editor.getByRole("button", { name: "发送并检查评分响应" }).click();
    await expect(editor.getByText("缺少检查周期").first()).toBeVisible();
    await editor
      .getByRole("button", { name: "将补写建议追加到编辑区" })
      .click();
    await expect(editor.getByRole("textbox", { name: /章节正文/ })).toHaveValue(
      /每次巡检后整理问题清单/,
    );
    const draft = editor.getByRole("textbox", { name: /章节正文/ });
    await draft.fill("巡检安排【待填写】。\n\n" + (await draft.inputValue()));
    await editor.getByRole("button", { name: "保存正文" }).click();
    await expect(editor).toHaveCount(0);
    await page
      .getByRole("navigation", { name: "主流程步骤" })
      .getByRole("button", { name: /复核与导出/ })
      .click();
    await page.getByText(/^建议核对 · 全文一致性/).click();
    await page.getByRole("button", { name: "发送并逐节检查评分响应" }).click();
    const review = page
      .locator("section")
      .filter({
        has: page.getByRole("heading", { name: "评分响应复核", exact: true }),
      })
      .last();
    await expect(review).toContainText("进度 2/2 节");
    await expect(review).toContainText("缺少检查周期");
    await review
      .getByRole("button", { name: "编辑正文", exact: true })
      .last()
      .click();
    await editor.getByRole("button", { name: "追加评分补写建议" }).click();
    await expect(editor.getByRole("textbox", { name: /章节正文/ })).toHaveValue(
      /每次巡检后整理问题清单/,
    );
    await editor.getByRole("button", { name: "保存正文" }).click();
    await expect(editor).toHaveCount(0);
    await expect(page.getByText("缺少检查周期")).toHaveCount(0);
    await page.getByRole("button", { name: /逐项评审并起草修复建议/ }).click();
    const apply = page.getByRole("button", { name: /一键修复所选/ });
    await expect(apply).toBeEnabled();
    await expect(
      page.getByText(/改为 巡检安排按计划登记/).first(),
    ).toBeVisible();
    await apply.click();
    await expect(apply).toHaveCount(0);
    await expect(page.getByText(/已保存 · 复评成功 1 项/)).toBeVisible();
    await page.getByText(/批量复核补写方案/).click();
    const confirm = page.getByRole("button", { name: /确认已核对的/ });
    await expect(confirm).toBeDisabled();
    await page.getByRole("checkbox", { name: /巡检安排按计划登记/ }).check();
    await confirm.click();
    await expect(page.getByText(/批量复核补写方案/)).toHaveCount(0);
    await expect(page.getByText(/复评结论.*已补充巡检安排/)).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: /逐项评审并起草修复建议/ }),
    ).toBeVisible();
  } finally {
    provider.closeAllConnections();
    provider.close();
    await app.close();
  }
});

test("独立商务标从工作台顶部自动回填，仅本地取值且不覆盖手工值", async () => {
  const name = "工作台自动回填测试";
  const company = "福建省二建建设集团有限公司";
  const draft = test.info().outputPath("自动回填底稿.docx");
  await writeTemplateDraft(draft, ["投标人名称", "项目编号"]);
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "资料库" })
      .click();
    await page.getByRole("button", { name: "填写企业信息" }).click();
    const profile = page.getByRole("dialog", { name: "企业基本信息" });
    await profile
      .getByRole("textbox", { name: "企业名称", exact: true })
      .fill(company);
    await profile.getByRole("button", { name: "保存" }).click();
    await expect(profile).toHaveCount(0);
    await openProjectList(page);

    await page.getByRole("button", { name: "新建项目" }).first().click();
    const create = page.getByRole("dialog", { name: "新建投标项目" });
    await create.getByRole("textbox", { name: "项目名称" }).fill(name);
    await create.getByRole("radio", { name: /独立商务标/ }).click();
    await create.getByRole("button", { name: "创建项目" }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "自动起草", exact: true }),
    ).toHaveCount(0);

    const steps = page.getByRole("navigation", { name: "主流程步骤" });
    await steps.getByRole("button", { name: /投标模板/ }).click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, draft);
    await page.getByRole("button", { name: "导入商务底稿" }).click();
    await expect(page.getByText("字段清单 2")).toBeVisible();
    await page.getByRole("button", { name: "确认字段清单" }).click();
    await expect(page.getByRole("button", { name: "重新编辑" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "自动起草", exact: true }),
    ).toHaveCount(0);

    async function fillLocally() {
      await page.getByRole("button", { name: "自动回填", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "商务回填" });
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "仅本地回填" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "自动回填", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("status").filter({ hasText: "已完成本地取值" }),
      ).toBeVisible();
    }

    await expect(
      page.getByRole("button", { name: "自动回填", exact: true }),
    ).toBeEnabled();
    await fillLocally();
    const id = await page.evaluate(async () => {
      const [project] = await window.projects.list();
      return project.id;
    });
    await expect
      .poll(async () => {
        const state = await page.evaluate(
          (projectId) => window.projects.readBusinessFill(projectId),
          id,
        );
        return state.values.find((item) => item.name === "投标人名称")?.value;
      })
      .toBe(company);

    await steps.getByRole("button", { name: /写作与回填/ }).click();
    const fillState = page.getByRole("region", { name: "商务回填状态" });
    await expect(fillState).toContainText(/已填 1/);
    await page.getByRole("button", { name: "按章", exact: true }).click();
    const review = page.getByRole("region", { name: "商务审核章节字段" });
    const bidder = review.getByRole("row", { name: /投标人名称/ });
    await expect(bidder).toContainText(company);

    await bidder.getByRole("button", { name: "改值" }).click();
    const edit = page.getByRole("dialog", { name: "人工填入字段值" });
    await edit.getByLabel("字段值").fill("人工核实的公司名称");
    await edit.getByRole("button", { name: "保存" }).click();
    await expect(bidder).toContainText("人工核实的公司名称");

    await fillLocally();
    await expect(bidder).toContainText("人工核实的公司名称");
    await expect(review.getByText(company)).toHaveCount(0);
    const after = await page.evaluate(
      (projectId) => window.projects.readBusinessFill(projectId),
      id,
    );
    expect(
      after.values.find((item) => item.name === "投标人名称"),
    ).toMatchObject({
      value: "人工核实的公司名称",
      source: "user",
    });
  } finally {
    await app.close();
  }
});
