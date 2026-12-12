import {
  existsSync,
  mkdtempSync,
  renameSync,
  symlinkSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { withProject as transaction } from "../../apps/desktop/src/main/infra/db/project-transaction";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  createPendingAsset,
  deleteProjectAsset,
  failAsset,
  listProjectAssets,
  projectAssetPath,
  replaceProjectAsset,
  storeAssetBytes,
} from "../../apps/desktop/src/main/modules/writing/assets";
import { PROJECT_SCHEMA_VERSION } from "../../apps/desktop/src/main/project-schema";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

let root: string;
let folder: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "chengtou-project-assets-"));
  const store = new ProjectStore(root);
  folder = store.projectFolder(store.create("资源测试").id);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function withProject<T>(use: (db: DatabaseSync) => T): T {
  return transaction(folder, use);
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

function source(name: string, contents: Buffer | string) {
  const path = join(root, name);
  writeFileSync(path, contents);
  return path;
}

function pending(
  overrides: Partial<Parameters<typeof createPendingAsset>[1]> = {},
) {
  return withProject((db) =>
    createPendingAsset(db, { kind: "ai_image", ...overrides }),
  );
}

test("新项目库带资源表，待生成资源落盘后记下格式、尺寸和内容指纹", () => {
  const version = withProject(
    (db) => db.prepare("PRAGMA user_version").get()?.user_version,
  );
  expect(version).toBe(PROJECT_SCHEMA_VERSION);

  const asset = pending({
    nodeId: "chapter-1",
    prompt: "巡检路线示意图",
    generationMode: "test-image",
  });
  expect(asset).toMatchObject({
    status: "pending",
    nodeId: "chapter-1",
    kind: "ai_image",
    filePath: null,
    format: null,
    sha256: null,
    sizeBytes: 0,
    failure: null,
    prompt: "巡检路线示意图",
    generationMode: "test-image",
  });
  expect(projectAssetPath(folder, asset.id)).toBeNull();

  const stored = withProject((db) =>
    storeAssetBytes(db, folder, asset.id, png(640, 480)),
  );
  expect(stored).toMatchObject({
    id: asset.id,
    status: "ready",
    format: "png",
    width: 640,
    height: 480,
    sizeBytes: 24,
  });
  expect(stored.filePath).toBe(
    `assets/ai/${asset.id}-${stored.sha256?.slice(0, 16)}.png`,
  );
  expect(projectAssetPath(folder, asset.id)).toBe(
    join(folder, stored.filePath as string),
  );
});

test("识别不出的字节按原样保留并记为未知格式", () => {
  const asset = pending({ kind: "original", sourceRef: "原方案第 3 章" });
  const stored = withProject((db) =>
    storeAssetBytes(db, folder, asset.id, Buffer.from("无法识别的图片字节")),
  );
  expect(stored).toMatchObject({ status: "ready", format: null, width: null });
  expect(stored.filePath).toMatch(/\.bin$/);
  expect(stored.sourceRef).toBe("原方案第 3 章");
});

test("替换只换文件内容，资源编号不变，旧文件随之移除", () => {
  const asset = pending({ nodeId: "chapter-1" });
  const first = withProject((db) =>
    storeAssetBytes(db, folder, asset.id, png(100, 100)),
  );
  const firstPath = projectAssetPath(folder, asset.id);

  const replaced = replaceProjectAsset(
    folder,
    asset.id,
    source("替换.png", png(200, 50)),
  );
  expect(replaced.status).toBe("replaced");
  if (replaced.status !== "replaced") return;
  expect(replaced.asset).toMatchObject({
    id: asset.id,
    status: "ready",
    width: 200,
    height: 50,
  });
  expect(replaced.asset.filePath).not.toBe(first.filePath);
  expect(existsSync(firstPath as string)).toBe(false);
  expect(projectAssetPath(folder, asset.id)).toBe(
    join(folder, replaced.asset.filePath as string),
  );
});

test("替换和删除遇到无效输入时不改动资源", () => {
  const asset = pending();
  const stored = withProject((db) =>
    storeAssetBytes(db, folder, asset.id, png(100, 100)),
  );
  const large = join(root, "超大.png");
  writeFileSync(large, png(10, 10));
  truncateSync(large, 21 * 1024 * 1024);

  expect(
    replaceProjectAsset(folder, asset.id, source("说明.txt", "不是图片")),
  ).toEqual({ status: "invalid", reason: "unsupported_file" });
  expect(replaceProjectAsset(folder, asset.id, large)).toEqual({
    status: "invalid",
    reason: "too_large",
  });
  expect(
    replaceProjectAsset(folder, asset.id, join(root, "不存在.png")),
  ).toEqual({ status: "invalid", reason: "malformed" });
  expect(replaceProjectAsset(folder, asset.id, 1)).toEqual({
    status: "invalid",
    reason: "malformed",
  });
  expect(
    replaceProjectAsset(folder, "不存在的资源", source("图.png", png(1, 1))),
  ).toEqual({ status: "not_found" });

  expect(listProjectAssets(folder)).toEqual([stored]);
  expect(projectAssetPath(folder, asset.id)).toBe(
    join(folder, stored.filePath as string),
  );
});

test("生成失败记下原因并移除文件，删除连同记录和文件一起清理", () => {
  const asset = pending();
  withProject((db) => storeAssetBytes(db, folder, asset.id, png(100, 100)));
  const path = projectAssetPath(folder, asset.id);

  const failed = withProject((db) =>
    failAsset(db, folder, asset.id, "图像模型未返回图片"),
  );
  expect(failed).toMatchObject({
    status: "failed",
    failure: "图像模型未返回图片",
    filePath: null,
    sha256: null,
    sizeBytes: 0,
  });
  expect(existsSync(path as string)).toBe(false);
  expect(projectAssetPath(folder, asset.id)).toBeNull();

  expect(deleteProjectAsset(folder, asset.id)).toEqual({ status: "deleted" });
  expect(deleteProjectAsset(folder, asset.id)).toEqual({ status: "not_found" });
  expect(deleteProjectAsset(folder, 1)).toEqual({ status: "not_found" });
  expect(listProjectAssets(folder)).toEqual([]);
});

test("列表按小节和类型筛选，筛选条件无效时拒绝", () => {
  const first = pending({ nodeId: "chapter-1", kind: "ai_image" });
  const second = pending({ nodeId: "chapter-1", kind: "mermaid" });
  const third = pending({ nodeId: "chapter-2", kind: "ai_image" });

  expect(
    listProjectAssets(folder)
      .map(({ id }) => id)
      .sort(),
  ).toEqual([first.id, second.id, third.id].sort());
  expect(listProjectAssets(folder, { nodeId: "chapter-1" })).toEqual([
    first,
    second,
  ]);
  expect(listProjectAssets(folder, { kind: "ai_image" })).toEqual([
    first,
    third,
  ]);
  expect(
    listProjectAssets(folder, { nodeId: "chapter-2", kind: "mermaid" }),
  ).toEqual([]);
  expect(() => listProjectAssets(folder, { kind: "未知类型" })).toThrow();
  expect(() => listProjectAssets(folder, { nodeId: "" })).toThrow();
  expect(() => listProjectAssets(folder, "全部")).toThrow();
});

test("同一事务内登记的多条资源按登记先后列出", () => {
  const ids = withProject((db) => {
    const created: string[] = [];
    for (let index = 0; index < 50; index++)
      created.push(
        createPendingAsset(db, { nodeId: "chapter-1", kind: "mermaid" }).id,
      );
    return created;
  });
  expect(
    listProjectAssets(folder, { nodeId: "chapter-1" }).map(({ id }) => id),
  ).toEqual(ids);
});

test("替换事务回滚时仍可读取原图，同一事务换回原图也不能误删", () => {
  const asset = pending();
  const save = (db: DatabaseSync, width: number) =>
    storeAssetBytes(db, folder, asset.id, png(width, 200));
  const old = withProject((db) => save(db, 100));
  const path = projectAssetPath(folder, asset.id);
  expect(() =>
    withProject((db) => {
      save(db, 300);
      throw new Error("后续写入失败");
    }),
  ).toThrow("后续写入失败");
  expect(listProjectAssets(folder)).toEqual([old]);
  expect(projectAssetPath(folder, asset.id)).toBe(path);
  withProject((db) => {
    save(db, 300);
    save(db, 100);
  });
  expect(projectAssetPath(folder, asset.id)).toBe(path);
});

test("图片目录被替换成项目外的链接后，不打开、改写或删除外部图片", () => {
  const asset = pending();
  const first = withProject((db) =>
    storeAssetBytes(db, folder, asset.id, png(100, 100)),
  );
  const images = join(folder, "assets", "ai");
  const external = join(root, "other");
  renameSync(images, external);
  symlinkSync(external, images, "junction");
  expect(projectAssetPath(folder, asset.id)).toBeNull();
  expect(() =>
    replaceProjectAsset(folder, asset.id, source("替换.png", png(200, 200))),
  ).toThrow("无法保存图片");
  expect(listProjectAssets(folder)).toEqual([first]);
  expect(deleteProjectAsset(folder, asset.id)).toEqual({ status: "deleted" });
  expect(existsSync(join(external, first.filePath.split("/").at(-1)!))).toBe(
    true,
  );
});

test.each([39, 40])(
  "V%i 项目从列表重开后补齐配图表，保留已有数据",
  (version) => {
    const store = new ProjectStore(root);
    const id = basename(folder);
    const prior = version === 40 ? [pending({ prompt: "已有图片" })] : [];
    withProject((db) => {
      db.exec("DROP TABLE asset_image_run");
      if (version === 39) db.exec("DROP TABLE asset");
      db.exec("PRAGMA user_version=" + version);
    });
    expect(store.list().map((row) => row.id)).toContain(id);
    expect(store.open(id)?.id).toBe(id);
    expect(listProjectAssets(folder)).toEqual(prior);
    withProject((db) => {
      expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(
        PROJECT_SCHEMA_VERSION,
      );
      expect(db.prepare("SELECT * FROM asset_image_run").all()).toEqual([]);
    });
  },
);
