import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { generateImage } from "../../apps/desktop/src/main/infra/ai/image-generations";
import { withProject } from "../../apps/desktop/src/main/infra/db/project-transaction";
import { AssetImageRunner } from "../../apps/desktop/src/main/modules/writing/asset-image-runner";
import { insertImageRun } from "../../apps/desktop/src/main/modules/writing/asset-image-runs";
import {
  createPendingAsset,
  deleteProjectAsset,
  listProjectAssets,
  projectAssetPath,
  restateAssetPrompt,
  storeAssetBytes,
} from "../../apps/desktop/src/main/modules/writing/assets";
import { dismissFinishedTasks } from "../../apps/desktop/src/main/modules/writing/dismiss-finished-tasks";
import { ProjectStore } from "../../apps/desktop/src/main/projects";
import {
  prepareWritingProject,
  runModelBody,
  saveFigurePlan,
} from "./support/writing-project";

const model = {
  baseUrl: "https://model.invalid/v1",
  apiKey: "test-key",
  model: "test-image-model",
  defaultSize: "wide",
  timeoutMs: 1_000,
  concurrency: 2,
};

function settings(overrides: Partial<typeof model> = {}) {
  return {
    select: vi
      .fn()
      .mockReturnValue({ status: "ready", model: { ...model, ...overrides } }),
  };
}

/** 只含识别所需签名和 IHDR 的 PNG。 */
function png(width: number, height: number) {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

type Received = Awaited<ReturnType<typeof generateImage>>;

function generated(width = 1920, height = 1080): Received {
  return {
    ok: true,
    bytes: png(width, height),
    image: { format: "png", width, height },
    usage: { inputTokens: 3, outputTokens: 0 },
    elapsedMs: 1_200,
  };
}

function request(asset: { updatedAt: string }, expectedSize = "1920x1080") {
  return {
    expectedUpdatedAt: asset.updatedAt,
    expectedSize,
    runId: randomUUID(),
    settingsRevision: "a".repeat(64),
  };
}

/** 手动决定一次生图何时返回，用于控制并发和取消。 */
function deferredImage() {
  let resolve!: (value: Received) => void;
  const promise = new Promise<Received>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function newProject() {
  const root = mkdtempSync(join(tmpdir(), "asset-image-"));
  const store = new ProjectStore(root);
  const { id } = store.create("图片生成测试");
  const folder = store.projectFolder(id);
  return {
    id,
    folder,
    pending: (prompt: string) =>
      withProject(folder, (db) =>
        createPendingAsset(db, { kind: "ai_image", prompt }),
      ),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("按资源提示词生成并落盘，记下模型、尺寸、用量和输出摘要", async () => {
  const project = newProject();
  try {
    const asset = project.pending("厂区鸟瞰");
    const send = vi.fn<typeof generateImage>().mockResolvedValue(generated());
    const runner = new AssetImageRunner(settings(), send);
    const call = request(asset);

    const result = await runner.regenerate(project.folder, asset.id, call);
    expect(result).toMatchObject({
      status: "stored",
      run: {
        id: call.runId,
        assetId: asset.id,
        status: "completed",
        model: "test-image-model",
        size: "1920x1080",
        elapsedMs: 1_200,
        inputTokens: 3,
        outputTokens: 0,
        output: {
          format: "png",
          width: 1920,
          height: 1080,
          sizeBytes: 24,
          sha256: expect.any(String),
        },
      },
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0].slice(1, 3)).toEqual(["厂区鸟瞰", "1920x1080"]);

    const [stored] = listProjectAssets(project.folder);
    expect(stored).toMatchObject({
      status: "ready",
      generationMode: "test-image-model",
      format: "png",
      width: 1920,
      height: 1080,
      failure: null,
    });
    expect(result.status === "stored" && result.run.output?.sha256).toBe(
      stored.sha256,
    );
    expect(existsSync(projectAssetPath(project.folder, asset.id)!)).toBe(true);
    expect(runner.list(project.folder, project.id)).toMatchObject([
      {
        id: call.runId,
        projectId: project.id,
        projectName: "图片生成测试",
        prompt: "厂区鸟瞰",
        status: "completed",
      },
    ]);

    expect(dismissFinishedTasks(project.folder)).toBe(1);
    expect(runner.list(project.folder, project.id)[0].dismissedAt).toEqual(
      expect.any(String),
    );
  } finally {
    project.cleanup();
  }
});

test("生成失败时待生成资源记下原因，已有图片的资源保留原图", async () => {
  const project = newProject();
  try {
    const pending = project.pending("厂区鸟瞰");
    const ready = project.pending("巡检路线");
    withProject(project.folder, (db) =>
      storeAssetBytes(db, project.folder, ready.id, png(64, 64), "local"),
    );
    const before = listProjectAssets(project.folder).find(
      (asset) => asset.id === ready.id,
    )!;
    const send = vi.fn<typeof generateImage>().mockResolvedValue({
      ok: false,
      phase: "request",
      reason: "http",
      httpStatus: 429,
      elapsedMs: 50,
    });
    const runner = new AssetImageRunner(settings(), send);

    await expect(
      runner.regenerate(project.folder, pending.id, request(pending)),
    ).resolves.toMatchObject({
      status: "stored",
      run: {
        status: "failed",
        elapsedMs: 50,
        failure: { phase: "request", reason: "http", httpStatus: 429 },
      },
    });
    await expect(
      runner.regenerate(project.folder, ready.id, request(before)),
    ).resolves.toMatchObject({ status: "stored", run: { status: "failed" } });

    const assets = listProjectAssets(project.folder);
    expect(assets.find((asset) => asset.id === pending.id)).toMatchObject({
      status: "failed",
      filePath: null,
      failure: "生图请求失败：图像模型网关拒绝了请求。 HTTP 429。",
    });
    expect(assets.find((asset) => asset.id === ready.id)).toEqual(before);
    expect(existsSync(projectAssetPath(project.folder, ready.id)!)).toBe(true);
  } finally {
    project.cleanup();
  }
});

test("模型未配置、配置已变、请求无效、资源不存在或类型不支持时不发送请求", async () => {
  const project = newProject();
  try {
    const asset = project.pending("厂区鸟瞰");
    const mermaid = withProject(project.folder, (db) =>
      createPendingAsset(db, { kind: "mermaid", prompt: "graph TD; A-->B;" }),
    );
    const send = vi.fn<typeof generateImage>();
    const unavailable = new AssetImageRunner(
      { select: vi.fn().mockReturnValue({ status: "model_unavailable" }) },
      send,
    );
    const changed = new AssetImageRunner(
      { select: vi.fn().mockReturnValue({ status: "settings_changed" }) },
      send,
    );
    const runner = new AssetImageRunner(settings(), send);

    await expect(
      unavailable.regenerate(project.folder, asset.id, request(asset)),
    ).resolves.toEqual({ status: "model_unavailable" });
    await expect(
      changed.regenerate(project.folder, asset.id, request(asset)),
    ).resolves.toEqual({ status: "settings_changed" });
    for (const invalid of [
      { runId: "not-a-uuid", settingsRevision: "a".repeat(64) },
      { runId: randomUUID(), settingsRevision: "stale" },
      null,
    ])
      await expect(
        runner.regenerate(project.folder, asset.id, invalid),
      ).resolves.toEqual({ status: "invalid_request" });
    await expect(
      runner.regenerate(project.folder, "not-an-asset", request(asset)),
    ).resolves.toEqual({ status: "invalid_request" });
    await expect(
      runner.regenerate(project.folder, randomUUID(), request(asset)),
    ).resolves.toEqual({ status: "not_found" });
    await expect(
      runner.regenerate(project.folder, mermaid.id, request(asset)),
    ).resolves.toEqual({ status: "unsupported", kind: "mermaid" });
    expect(send).not.toHaveBeenCalled();
    expect(runner.list(project.folder, project.id)).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("同一资源只生成一次；同一编号重复提交返回已有记录", async () => {
  const project = newProject();
  try {
    const asset = project.pending("厂区鸟瞰");
    const gate = deferredImage();
    const send = vi.fn<typeof generateImage>().mockReturnValue(gate.promise);
    const runner = new AssetImageRunner(settings(), send);
    const first = request(asset);
    const pending = runner.regenerate(project.folder, asset.id, first);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    await expect(
      runner.regenerate(project.folder, asset.id, request(asset)),
    ).resolves.toEqual({ status: "already_running" });
    gate.resolve(generated());
    await expect(pending).resolves.toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });

    await expect(
      runner.regenerate(project.folder, asset.id, first),
    ).resolves.toMatchObject({
      status: "stored",
      run: { id: first.runId, status: "completed" },
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(runner.list(project.folder, project.id)).toHaveLength(1);
  } finally {
    project.cleanup();
  }
});

test("并发不超过配置上限，超出的请求按到达顺序排队", async () => {
  const project = newProject();
  try {
    const gates = [deferredImage(), deferredImage(), deferredImage()];
    const send = vi
      .fn<typeof generateImage>()
      .mockImplementation(() => gates[send.mock.calls.length - 1].promise);
    const runner = new AssetImageRunner(settings({ concurrency: 2 }), send);
    const calls = ["一", "二", "三"].map((prompt) => {
      const asset = project.pending(prompt);
      return runner.regenerate(project.folder, asset.id, request(asset));
    });
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls.map((call) => call[1])).toEqual(["一", "二"]);

    gates[0].resolve(generated());
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(3));
    expect(send.mock.calls[2][1]).toBe("三");
    gates[1].resolve(generated());
    gates[2].resolve(generated(64, 64));
    for (const call of calls)
      await expect(call).resolves.toMatchObject({
        status: "stored",
        run: { status: "completed" },
      });
  } finally {
    project.cleanup();
  }
});

test("排队中取消不发送也不留记录；进行中取消不改资源", async () => {
  const project = newProject();
  try {
    const queued = project.pending("排队");
    const running = project.pending("进行中");
    const send = vi.fn<typeof generateImage>().mockImplementation(
      (_, __, ___, signal) =>
        new Promise<Received>((resolve) => {
          signal?.addEventListener("abort", () =>
            resolve({
              ok: false,
              phase: "request",
              reason: "cancelled",
              elapsedMs: 5,
            }),
          );
        }),
    );
    const runner = new AssetImageRunner(settings({ concurrency: 1 }), send);
    const first = request(running);
    const second = request(queued);
    const inFlight = runner.regenerate(project.folder, running.id, first);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const waiting = runner.regenerate(project.folder, queued.id, second);

    await expect(
      runner.regenerate(project.folder, queued.id, second),
    ).resolves.toEqual({ status: "already_running" });
    await expect(
      runner.regenerate(project.folder, queued.id, request(queued)),
    ).resolves.toEqual({ status: "already_running" });
    expect(runner.cancel(project.folder, "not-a-uuid")).toBe(false);
    expect(runner.cancel(project.folder, second.runId)).toBe(true);
    await expect(waiting).resolves.toEqual({ status: "cancelled" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(runner.cancel(project.folder, first.runId)).toBe(true);
    await expect(inFlight).resolves.toMatchObject({
      status: "stored",
      run: { status: "cancelled" },
    });
    expect(runner.cancel(project.folder, first.runId)).toBe(false);

    expect(listProjectAssets(project.folder)).toMatchObject([
      { status: "pending", prompt: "排队" },
      { status: "pending", prompt: "进行中" },
    ]);
    expect(runner.list(project.folder, project.id)).toMatchObject([
      { id: first.runId, status: "cancelled" },
    ]);
  } finally {
    project.cleanup();
  }
});

test("图片已完整取回时照常落盘，不因取消而丢弃", async () => {
  const project = newProject();
  try {
    const asset = project.pending("厂区鸟瞰");
    const send = vi.fn<typeof generateImage>().mockImplementation(
      (_, __, ___, signal) =>
        new Promise<Received>((resolve) => {
          signal?.addEventListener("abort", () => resolve(generated()));
        }),
    );
    const runner = new AssetImageRunner(settings(), send);
    const call = request(asset);
    const pending = runner.regenerate(project.folder, asset.id, call);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    runner.cancel(project.folder, call.runId);

    await expect(pending).resolves.toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });
    expect(listProjectAssets(project.folder)[0]).toMatchObject({
      status: "ready",
      width: 1920,
    });
  } finally {
    project.cleanup();
  }
});

test("请求期间提示词被改写时结果不落盘，记为输入已变化", async () => {
  const project = newProject();
  try {
    const asset = project.pending("厂区鸟瞰");
    const gate = deferredImage();
    const send = vi.fn<typeof generateImage>().mockReturnValue(gate.promise);
    const runner = new AssetImageRunner(settings(), send);
    const pending = runner.regenerate(project.folder, asset.id, request(asset));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    withProject(project.folder, (db) =>
      restateAssetPrompt(db, project.folder, asset.id, "新的图意"),
    );
    gate.resolve(generated());

    await expect(pending).resolves.toMatchObject({
      status: "stored",
      run: { status: "input_changed" },
    });
    expect(listProjectAssets(project.folder)[0]).toMatchObject({
      status: "pending",
      prompt: "新的图意",
      filePath: null,
    });
  } finally {
    project.cleanup();
  }
});

test("排队期间资源被改写时请求不发出", async () => {
  const project = newProject();
  try {
    const running = project.pending("进行中");
    const queued = project.pending("排队");
    const gate = deferredImage();
    const send = vi.fn<typeof generateImage>().mockReturnValue(gate.promise);
    const runner = new AssetImageRunner(settings({ concurrency: 1 }), send);
    const inFlight = runner.regenerate(
      project.folder,
      running.id,
      request(running),
    );
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    const waiting = runner.regenerate(
      project.folder,
      queued.id,
      request(queued),
    );
    withProject(project.folder, (db) =>
      restateAssetPrompt(db, project.folder, queued.id, "新的图意"),
    );
    gate.resolve(generated());

    await expect(waiting).resolves.toEqual({ status: "input_changed" });
    await expect(inFlight).resolves.toMatchObject({
      status: "stored",
      run: { status: "completed" },
    });
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    project.cleanup();
  }
});

test("删除资源会清理它的生成记录；孤儿记录记为中断", async () => {
  const project = newProject();
  try {
    const asset = project.pending("厂区鸟瞰");
    const send = vi.fn<typeof generateImage>().mockResolvedValue(generated());
    const runner = new AssetImageRunner(settings(), send);
    await runner.regenerate(project.folder, asset.id, request(asset));
    expect(deleteProjectAsset(project.folder, asset.id)).toEqual({
      status: "deleted",
    });
    expect(runner.list(project.folder, project.id)).toEqual([]);

    const orphan = project.pending("孤儿");
    const expired = project.pending("过期");
    withProject(project.folder, (db) => {
      const startedAt = new Date().toISOString();
      insertImageRun(db, {
        id: randomUUID(),
        assetId: orphan.id,
        workerId: "other-worker",
        workerPid: 2_147_483_647,
        expiresAt: Date.now() + 60_000,
        startedAt,
        model: "test-image-model",
        size: "1024x1024",
        prompt: "孤儿",
      });
      insertImageRun(db, {
        id: randomUUID(),
        assetId: expired.id,
        workerId: "other-worker",
        workerPid: process.pid,
        expiresAt: Date.now() - 1,
        startedAt,
        model: "test-image-model",
        size: "1024x1024",
        prompt: "过期",
      });
    });
    expect(
      runner
        .list(project.folder, project.id)
        .map(({ prompt, status }) => ({ prompt, status }))
        .sort((a, b) => a.prompt.localeCompare(b.prompt)),
    ).toEqual([
      { prompt: "孤儿", status: "interrupted" },
      { prompt: "过期", status: "interrupted" },
    ]);
  } finally {
    project.cleanup();
  }
});

test("资源被正文引用时按配图的版式比例请求图像模型", async () => {
  const project = await prepareWritingProject();
  try {
    const [chapterId] = project.chapters;
    saveFigurePlan(project, chapterId);
    const { adopt } = await runModelBody(
      project,
      chapterId,
      [
        "见下图。",
        "",
        "图：厂区鸟瞰",
        "生成：ai_image",
        "尺寸：tall",
        "适应：cover",
        "提示：厂区鸟瞰，傍晚",
        "",
        "以上。",
      ].join("\n"),
    );
    adopt();
    const [asset] = listProjectAssets(project.folder, { nodeId: chapterId });
    const send = vi
      .fn<typeof generateImage>()
      .mockResolvedValue(generated(1080, 1920));
    const runner = new AssetImageRunner(settings(), send);

    await expect(
      runner.regenerate(project.folder, asset.id, request(asset, "1080x1920")),
    ).resolves.toMatchObject({
      status: "stored",
      run: { status: "completed", size: "1080x1920" },
    });
    expect(send.mock.calls[0].slice(1, 3)).toEqual([
      "厂区鸟瞰，傍晚",
      "1080x1920",
    ]);
  } finally {
    project.cleanup();
  }
});

test("图意含敏感字段或凭据、确认的资源或尺寸过期时均不外发", async () => {
  const project = newProject();
  try {
    const send = vi.fn<typeof generateImage>().mockResolvedValue(generated());
    const runner = new AssetImageRunner(settings(), send);
    for (const prompt of [
      "图中写上联系电话：13800000000",
      "图中写上test-key",
    ]) {
      const asset = project.pending(prompt);
      expect(
        await runner.regenerate(project.folder, asset.id, request(asset)),
      ).toEqual({ status: "sensitive_material" });
    }
    const asset = project.pending("巡检现场");
    expect(
      await runner.regenerate(
        project.folder,
        asset.id,
        request(asset, "1080x1920"),
      ),
    ).toEqual({ status: "input_changed" });
    withProject(project.folder, (db) =>
      restateAssetPrompt(db, project.folder, asset.id, "新图意"),
    );
    expect(
      await runner.regenerate(project.folder, asset.id, request(asset)),
    ).toEqual({ status: "input_changed" });
    expect(send).not.toHaveBeenCalled();
    expect(runner.list(project.folder, project.id)).toHaveLength(0);
  } finally {
    project.cleanup();
  }
});

test("旧请求的失败不污染已修改的提示词", async () => {
  const project = newProject();
  try {
    const asset = project.pending("巡检现场");
    const runner = new AssetImageRunner(settings(), async () => {
      withProject(project.folder, (db) =>
        restateAssetPrompt(db, project.folder, asset.id, "新图意"),
      );
      return {
        ok: false,
        phase: "request",
        reason: "timeout",
        elapsedMs: 1000,
      };
    });
    expect(
      await runner.regenerate(project.folder, asset.id, request(asset)),
    ).toMatchObject({ status: "stored", run: { status: "input_changed" } });
    expect(listProjectAssets(project.folder)[0]).toMatchObject({
      status: "pending",
      prompt: "新图意",
      failure: null,
    });
  } finally {
    project.cleanup();
  }
});

test("图片写入失败立即结束任务，可以重试", async () => {
  const project = newProject();
  try {
    const asset = project.pending("巡检现场");
    const target = join(project.folder, "assets", "ai");
    mkdirSync(join(project.folder, "assets"), { recursive: true });
    rmSync(target, { recursive: true, force: true });
    writeFileSync(target, "无法写入目录");
    const runner = new AssetImageRunner(settings(), async () => generated());
    expect(
      await runner.regenerate(project.folder, asset.id, request(asset)),
    ).toMatchObject({
      status: "stored",
      run: { status: "failed", failure: { reason: "storage" } },
    });
    rmSync(target);
    const [failed] = listProjectAssets(project.folder);
    expect(
      await runner.regenerate(project.folder, asset.id, request(failed)),
    ).toMatchObject({ status: "stored", run: { status: "completed" } });
  } finally {
    project.cleanup();
  }
});
