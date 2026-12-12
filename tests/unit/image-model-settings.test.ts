import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { ImageModelPreferences } from "@chengtou/contracts";
import { ImageModelSettingsStore } from "../../apps/desktop/src/main/infra/config/image-model-settings";
import type { generateImage } from "../../apps/desktop/src/main/infra/ai/image-generations";
import { TextModelSettingsStore } from "../../apps/desktop/src/main/infra/config/text-model-settings";

const model: ImageModelPreferences = {
  baseUrl: "https://model.invalid/v1",
  model: "test-image-model",
  defaultSize: "wide",
  timeoutMs: 90_000,
  concurrency: 2,
};

function folder() {
  return mkdtempSync(join(tmpdir(), "chengtou-image-settings-"));
}

function png() {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(1920, 16);
  bytes.writeUInt32BE(1080, 20);
  return bytes;
}

test("未配置时为空；保存后读到就绪配置，密钥不出现在投影里", () => {
  const root = folder();
  const store = new ImageModelSettingsStore(root);
  expect(store.read()).toEqual({
    status: "empty",
    revision: expect.any(String),
  });
  expect(store.activeModel()).toBeUndefined();

  const empty = store.read();
  if (empty.status !== "empty") throw new Error("应为未配置。");
  expect(
    store.save({ expectedRevision: empty.revision, model, apiKey: "test-key" }),
  ).toMatchObject({ status: "saved", settings: { status: "ready", model } });

  expect(store.read()).toMatchObject({
    status: "ready",
    recovered: false,
    model,
  });
  expect(JSON.stringify(store.read())).not.toContain("test-key");
  expect(store.activeModel()).toEqual({ ...model, apiKey: "test-key" });
  expect(existsSync(join(root, "user_config.json"))).toBe(true);
});

test("保存其他段落不会让图像段的修订失效，未知字段原样保留", () => {
  const root = folder();
  const image = new ImageModelSettingsStore(root);
  const text = new TextModelSettingsStore(root);
  writeFileSync(
    join(root, "user_config.json"),
    JSON.stringify({
      future: { keep: true },
      imageModel: { ...model, apiKey: "image-key", note: "keep" },
    }),
  );
  const before = image.read();
  if (before.status !== "ready") throw new Error("应已配置。");
  const textEmpty = text.read();
  if (textEmpty.status !== "empty") throw new Error("文本模型应为未配置。");
  expect(
    text.save({
      expectedRevision: textEmpty.revision,
      model: {
        baseUrl: "https://model.invalid/v1",
        model: "test-text-model",
        jsonMode: true,
        timeoutMs: 60_000,
      },
      apiKey: "text-key",
    }),
  ).toMatchObject({ status: "saved" });

  expect(image.read()).toEqual(before);
  const document = JSON.parse(
    readFileSync(join(root, "user_config.json"), "utf8"),
  );
  expect(document.future).toEqual({ keep: true });
  expect(document.imageModel.note).toBe("keep");
  expect(document.imageModel.apiKey).toBe("image-key");
  expect(document.textModel.apiKey).toBe("text-key");
});

test("换服务地址时必须重新填写密钥；同一服务沿用已保存的密钥", () => {
  const root = folder();
  const store = new ImageModelSettingsStore(root);
  const empty = store.read();
  if (empty.status !== "empty") throw new Error("应为未配置。");
  store.save({ expectedRevision: empty.revision, model, apiKey: "test-key" });

  const saved = store.read();
  if (saved.status !== "ready") throw new Error("应已保存。");
  const other = { ...model, baseUrl: "https://other.invalid/v1" };
  expect(
    store.save({ expectedRevision: saved.revision, model: other }),
  ).toEqual({ status: "key_required" });
  expect(
    store.save({
      expectedRevision: saved.revision,
      model: other,
      apiKey: "other-key",
    }),
  ).toMatchObject({ status: "saved" });
  expect(store.activeModel()?.apiKey).toBe("other-key");

  const moved = store.read();
  if (moved.status !== "ready") throw new Error("应已保存。");
  expect(
    store.save({
      expectedRevision: moved.revision,
      model: { ...other, model: "next" },
    }),
  ).toMatchObject({ status: "saved" });
  expect(store.activeModel()?.apiKey).toBe("other-key");
});

test("过期修订和越界值都不写文件", () => {
  const root = folder();
  const store = new ImageModelSettingsStore(root);
  const empty = store.read();
  if (empty.status !== "empty") throw new Error("应为未配置。");
  const invalid: [string, unknown][] = [
    ["并发下限", { ...model, concurrency: 0 }],
    ["并发上限", { ...model, concurrency: 5 }],
    ["并发非整数", { ...model, concurrency: 1.5 }],
    ["比例", { ...model, defaultSize: "huge" }],
    ["超时", { ...model, timeoutMs: 0 }],
    ["地址", { ...model, baseUrl: "http://model.invalid/v1" }],
    ["模型名为空", { ...model, model: "  " }],
  ];
  for (const [name, value] of invalid)
    expect(
      store.save({
        expectedRevision: empty.revision,
        model: value as ImageModelPreferences,
        apiKey: "test-key",
      }),
      name,
    ).toEqual({ status: "invalid" });
  expect(
    store.save({ expectedRevision: "stale", model, apiKey: "test-key" }),
  ).toEqual({
    status: "changed",
  });
  expect(existsSync(join(root, "user_config.json"))).toBe(false);
});

test("主文件损坏时回退到备份，修复后保留那份备份", () => {
  const root = folder();
  const store = new ImageModelSettingsStore(root);
  const empty = store.read();
  if (empty.status !== "empty") throw new Error("应为未配置。");
  store.save({ expectedRevision: empty.revision, model, apiKey: "first-key" });
  const first = store.read();
  if (first.status !== "ready") throw new Error("应已保存。");
  store.save({
    expectedRevision: first.revision,
    model: { ...model, model: "second-image-model" },
    apiKey: "second-key",
  });
  writeFileSync(join(root, "user_config.json"), "{ broken");

  expect(store.read()).toMatchObject({
    status: "ready",
    recovered: true,
    model: { model: "test-image-model" },
  });
  const recovered = store.read();
  if (recovered.status !== "ready") throw new Error("应已恢复。");
  expect(
    store.save({
      expectedRevision: recovered.revision,
      model,
      apiKey: "first-key",
    }),
  ).toMatchObject({ status: "saved", settings: { recovered: false } });
  expect(readFileSync(join(root, "user_config.backup.json"), "utf8")).toContain(
    "first-key",
  );
});

test("连接测试实际生成一张图并只回摘要，失败时不改配置", async () => {
  const root = folder();
  const send = vi.fn<typeof generateImage>();
  const store = new ImageModelSettingsStore(root, send);
  await expect(store.test("any")).resolves.toEqual({ status: "unavailable" });
  const empty = store.read();
  if (empty.status !== "empty") throw new Error("应为未配置。");
  store.save({ expectedRevision: empty.revision, model, apiKey: "test-key" });
  const saved = store.read();
  if (saved.status !== "ready") throw new Error("应已保存。");
  const before = readFileSync(join(root, "user_config.json"), "utf8");

  await expect(store.test("stale")).resolves.toEqual({ status: "changed" });
  expect(send).not.toHaveBeenCalled();

  send.mockResolvedValueOnce({
    ok: true,
    bytes: png(),
    image: { format: "png", width: 1920, height: 1080 },
    elapsedMs: 12_345,
  });
  await expect(store.test(saved.revision)).resolves.toEqual({
    status: "ready",
    elapsedMs: 12_345,
    image: { format: "png", width: 1920, height: 1080, sizeBytes: 24 },
  });
  expect(send.mock.calls[0].slice(1, 3)).toEqual([
    expect.stringContaining("测试图"),
    "1920x1080",
  ]);

  send.mockResolvedValueOnce({
    ok: false,
    phase: "request",
    reason: "http",
    httpStatus: 401,
    elapsedMs: 300,
  });
  await expect(store.test(saved.revision)).resolves.toEqual({
    status: "failed",
    elapsedMs: 300,
    phase: "request",
    reason: "http",
    httpStatus: 401,
  });
  expect(readFileSync(join(root, "user_config.json"), "utf8")).toBe(before);
});

test("写入失败时原配置保持不变；主文件和备份都损坏时给出 unreadable", () => {
  const root = folder();
  const store = new ImageModelSettingsStore(root);
  const empty = store.read();
  if (empty.status !== "empty") throw new Error("应为未配置。");
  store.save({ expectedRevision: empty.revision, model, apiKey: "test-key" });
  const first = store.read();
  if (first.status !== "ready") throw new Error("应已保存。");
  store.save({
    expectedRevision: first.revision,
    model: { ...model, concurrency: 3 },
  });
  rmSync(join(root, "user_config.backup.json"));
  mkdirSync(join(root, "user_config.backup.json"));
  const ready = store.read();
  if (ready.status !== "ready") throw new Error("应已保存。");

  expect(
    store.save({
      expectedRevision: ready.revision,
      model: { ...model, model: "next-image-model" },
      apiKey: "next-key",
    }),
  ).toEqual({ status: "write_failed" });
  expect(store.activeModel()).toEqual({
    ...model,
    concurrency: 3,
    apiKey: "test-key",
  });

  rmSync(join(root, "user_config.backup.json"), { recursive: true });
  writeFileSync(join(root, "user_config.json"), "{ broken");
  writeFileSync(join(root, "user_config.backup.json"), "[1, 2]");
  expect(store.read()).toEqual({ status: "unreadable" });
});

test("图像段损坏时保存文本模型仍保留可用备份，修复图像段不回退文本配置", () => {
  const root = folder();
  try {
    const image = new ImageModelSettingsStore(root);
    const text = new TextModelSettingsStore(root);
    const imageModel = { ...model, apiKey: "image-key" };
    const textModel = {
      baseUrl: "https://model.invalid/v1",
      model: "new-text",
      jsonMode: true,
      timeoutMs: 10000,
      apiKey: "new-key",
    };
    const file = join(root, "user_config.json");
    writeFileSync(
      file,
      JSON.stringify({
        imageModel: { ...imageModel, concurrency: 0 },
        textModel,
        other: 2,
      }),
    );
    writeFileSync(
      join(root, "user_config.backup.json"),
      JSON.stringify({
        imageModel,
        textModel: { ...textModel, model: "old-text", apiKey: "old-key" },
        other: 1,
      }),
    );
    const recovered = image.read();
    const current = text.read();
    if (current.status !== "ready" || recovered.status !== "ready")
      throw new Error("应可读取");
    expect(recovered.recovered).toBe(true);
    expect(
      text.save({
        expectedRevision: current.revision,
        model: { ...current.model, model: "latest-text" },
      }).status,
    ).toBe("saved");
    expect(image.read()).toEqual(recovered);
    expect(
      image.save({ expectedRevision: recovered.revision, model }).status,
    ).toBe("saved");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      imageModel,
      textModel: { ...textModel, model: "latest-text" },
      other: 2,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
