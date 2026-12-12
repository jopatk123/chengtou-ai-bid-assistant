import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AssetGenerationRunner } from "../../apps/desktop/src/main/modules/writing/asset-generation";
import {
  createPendingAsset,
  deleteProjectAsset,
  listProjectAssets,
  restateAssetPrompt,
  projectAssetPath,
  storeAssetBytes,
} from "../../apps/desktop/src/main/modules/writing/assets";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

const source = "graph TD; A[巡检]-->B[复核];";

let root: string;
let folder: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "chengtou-asset-generation-"));
  const store = new ProjectStore(root);
  folder = store.projectFolder(store.create("配图生成测试").id);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function withProject<T>(use: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const result = use(db);
    db.exec("COMMIT");
    return result;
  } finally {
    db.close();
  }
}

/** 合成 PNG：只含识别所需的签名和 IHDR。 */
function png(width: number, height: number) {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

function pending(
  overrides: Partial<Parameters<typeof createPendingAsset>[1]> = {},
) {
  return withProject((db) =>
    createPendingAsset(db, { kind: "mermaid", prompt: source, ...overrides }),
  );
}

test("待生成的 Mermaid 配图渲染后落盘为 PNG，并记下渲染方式", async () => {
  const asset = pending({ nodeId: "chapter-1" });
  const render = vi.fn().mockResolvedValue(png(2040, 1200));
  const runner = new AssetGenerationRunner(render);

  const generated = await runner.generate(folder, asset.id);
  expect(generated).toMatchObject({
    status: "generated",
    asset: {
      id: asset.id,
      status: "ready",
      format: "png",
      width: 2040,
      height: 1200,
      generationMode: "mermaid-local",
      prompt: source,
      failure: null,
    },
  });
  if (generated.status !== "generated") throw new Error("应生成成功");
  expect(render).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenCalledWith(source);
  expect(generated.asset.filePath).toBe(
    `assets/mermaid/${asset.id}-${generated.asset.sha256?.slice(0, 16)}.png`,
  );
  expect(projectAssetPath(folder, asset.id)).toBe(
    join(folder, generated.asset.filePath as string),
  );
});

test("渲染失败重试一次：成功则落盘，仍失败记下原因并保留源码", async () => {
  const flaky = pending();
  const flakyRender = vi
    .fn()
    .mockRejectedValueOnce(new Error("页面未就绪"))
    .mockResolvedValueOnce(png(800, 600));
  expect(
    await new AssetGenerationRunner(flakyRender).generate(folder, flaky.id),
  ).toMatchObject({ status: "generated", asset: { status: "ready" } });
  expect(flakyRender).toHaveBeenCalledTimes(2);

  const broken = pending();
  const brokenRender = vi
    .fn()
    .mockRejectedValue(new Error("解析错误：第 2 行"));
  const failed = await new AssetGenerationRunner(brokenRender).generate(
    folder,
    broken.id,
  );
  expect(failed).toMatchObject({
    status: "failed",
    reason: "解析错误：第 2 行",
    asset: {
      status: "failed",
      failure: "解析错误：第 2 行",
      filePath: null,
      sizeBytes: 0,
      // 源码留在记录里，用户可以据此修改或重新生成。
      prompt: source,
    },
  });
  expect(brokenRender).toHaveBeenCalledTimes(2);
  expect(projectAssetPath(folder, broken.id)).toBeNull();
});

test("重新生成失败不破坏已有图片，成功才换内容", async () => {
  const asset = pending();
  const first = withProject((db) =>
    storeAssetBytes(db, folder, asset.id, png(100, 100)),
  );
  const firstPath = projectAssetPath(folder, asset.id);

  const failing = new AssetGenerationRunner(
    vi.fn().mockRejectedValue(new Error("解析错误")),
  );
  const failed = await failing.generate(folder, asset.id);
  expect(failed).toMatchObject({
    status: "failed",
    reason: "解析错误",
    asset: { status: "ready", sha256: first.sha256, failure: null },
  });
  expect(existsSync(firstPath as string)).toBe(true);

  const second = await new AssetGenerationRunner(
    vi.fn().mockResolvedValue(png(300, 200)),
  ).generate(folder, asset.id);
  expect(second).toMatchObject({
    status: "generated",
    asset: { status: "ready", width: 300, height: 200 },
  });
  expect(existsSync(firstPath as string)).toBe(false);
  expect(projectAssetPath(folder, asset.id)).not.toBe(firstPath);
});

test("只有 Mermaid 配图可生成；无效编号、缺少提示词和空结果都不改动资源", async () => {
  const render = vi.fn().mockResolvedValue(png(10, 10));
  const runner = new AssetGenerationRunner(render);

  const image = pending({ kind: "ai_image" });
  expect(await runner.generate(folder, image.id)).toEqual({
    status: "unsupported",
    kind: "ai_image",
  });
  expect(await runner.generate(folder, "不存在的资源")).toEqual({
    status: "not_found",
  });
  expect(await runner.generate(folder, 1)).toEqual({ status: "not_found" });

  const blank = pending({ prompt: "   " });
  expect(await runner.generate(folder, blank.id)).toMatchObject({
    status: "failed",
    reason: "配图缺少提示词，无法生成。",
    asset: { status: "failed" },
  });

  const empty = pending();
  const emptyResult = await new AssetGenerationRunner(
    vi.fn().mockResolvedValue(new Uint8Array()),
  ).generate(folder, empty.id);
  expect(emptyResult).toMatchObject({
    status: "failed",
    reason: "渲染结果为空。",
  });
  expect(projectAssetPath(folder, empty.id)).toBeNull();
  expect(render).not.toHaveBeenCalled();
});

test("同一资源不并发生成；失败原因只留一句可读文字", async () => {
  const asset = pending();
  let release!: (bytes: Uint8Array) => void;
  const render = vi.fn().mockReturnValue(
    new Promise<Uint8Array>((done) => {
      release = done;
    }),
  );
  const runner = new AssetGenerationRunner(render);
  const running = runner.generate(folder, asset.id);
  expect(await runner.generate(folder, asset.id)).toEqual({ status: "busy" });
  release(png(10, 10));
  expect(await running).toMatchObject({ status: "generated" });
  // 结束后可以再次生成。
  expect(await runner.generate(folder, asset.id)).toMatchObject({
    status: "generated",
  });

  const noisy = pending();
  const long = `渲染失败\n${"原因".repeat(400)}`;
  const result = await new AssetGenerationRunner(
    vi.fn().mockRejectedValue(new Error(long)),
  ).generate(folder, noisy.id);
  if (result.status !== "failed") throw new Error("应记为失败");
  expect(result.reason).toHaveLength(300);
  expect(result.reason).not.toContain("\n");
  expect(result.asset.failure).toBe(result.reason);
});

test("渲染期间修改源码、替换或删除资源，迟到的成功和失败都不覆盖新状态", async () => {
  const edited = pending();
  const changed = new AssetGenerationRunner(async () => {
    withProject((db) =>
      restateAssetPrompt(db, folder, edited.id, "graph TD; B-->C"),
    );
    return png(10, 10);
  });
  expect(await changed.generate(folder, edited.id)).toEqual({
    status: "input_changed",
  });
  expect(listProjectAssets(folder)[0]).toMatchObject({
    status: "pending",
    prompt: "graph TD; B-->C",
  });

  const replaced = pending();
  const failed = new AssetGenerationRunner(async () => {
    withProject((db) => storeAssetBytes(db, folder, replaced.id, png(20, 20)));
    throw new Error("旧源码有误");
  });
  expect(await failed.generate(folder, replaced.id)).toEqual({
    status: "input_changed",
  });
  expect(listProjectAssets(folder)[1]).toMatchObject({
    status: "ready",
    width: 20,
  });

  const deleted = pending();
  const removed = new AssetGenerationRunner(async () => {
    deleteProjectAsset(folder, deleted.id);
    return png(10, 10);
  });
  expect(await removed.generate(folder, deleted.id)).toEqual({
    status: "not_found",
  });
});
