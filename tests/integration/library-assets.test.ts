import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  addLibraryAssets,
  deleteLibraryAsset,
  libraryAssetPath,
  listLibraryAssets,
} from "../../apps/desktop/src/main/modules/library/assets";

let folder: string;
let file: string;
let source: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "chengtou-assets-"));
  file = join(folder, "library", "library.db");
  source = join(folder, "source");
  mkdirSync(source, { recursive: true });
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function write(name: string, content: string) {
  const path = join(source, name);
  writeFileSync(path, content);
  return path;
}

function add(paths: string[], kind = "资质证书", tags: string[] = ["正本"]) {
  return addLibraryAssets(file, { kind, tags, paths });
}

test("导入后按内容哈希去重，列表给出分类、标签、大小和引用数", () => {
  const first = write("正本.png", "证书图片内容");
  const second = write("副本.jpg", "另一张图片");
  const copy = write("正本-副本.png", "证书图片内容");

  expect(add([first, second])).toMatchObject({
    status: "imported",
    duplicates: 0,
  });
  const duplicate = add([copy]);
  expect(duplicate).toMatchObject({ status: "imported", duplicates: 1 });
  if (duplicate.status !== "imported") return;

  const assets = listLibraryAssets(file);
  expect(assets).toHaveLength(2);
  expect(assets.map((asset) => asset.name).sort()).toEqual([
    "副本.jpg",
    "正本.png",
  ]);
  expect(assets[0]).toMatchObject({ kind: "资质证书", references: 0 });
  expect(assets.find((asset) => asset.name === "正本.png")).toMatchObject({
    id: duplicate.assets[0].id,
    tags: ["正本"],
    sizeBytes: Buffer.byteLength("证书图片内容"),
  });

  // 复制到资料库的文件可按条目打开。
  const path = libraryAssetPath(file, duplicate.assets[0].id);
  expect(path).toMatch(/library[\\/]assets[\\/][a-f0-9-]+\.png$/);
});

test("不合规的请求与文件整体拒绝，资料库保持原样", () => {
  const before = add([write("正本.png", "证书图片内容")]);
  expect(before.status).toBe("imported");
  const snapshot = listLibraryAssets(file);

  expect(add([write("说明.txt", "不是图片")])).toEqual({
    status: "invalid",
    reason: "unsupported_file",
  });
  const large = join(source, "超大.png");
  writeFileSync(large, "");
  truncateSync(large, 21 * 1024 * 1024);
  expect(add([large])).toEqual({ status: "invalid", reason: "too_large" });
  expect(add([write("合格.png", "合格内容")], "未知分类")).toEqual({
    status: "invalid",
    reason: "kind_invalid",
  });
  expect(add([])).toEqual({ status: "invalid", reason: "malformed" });

  expect(listLibraryAssets(file)).toEqual(snapshot);
});

test("被资信条目引用的图片不能删除，解除引用后连同文件一起移除", () => {
  const imported = add([write("正本.png", "证书图片内容")]);
  if (imported.status !== "imported") throw new Error("导入应成功");
  const asset = imported.assets[0];
  const path = libraryAssetPath(file, asset.id);

  const db = new DatabaseSync(file);
  try {
    db.prepare(
      `INSERT INTO credential_certificate (id, name, image_asset_ids_json, updated_at)
       VALUES ('ce-1', '照明一级', ?, '2026-12-12T00:00:00.000Z')`,
    ).run(JSON.stringify([asset.id]));
  } finally {
    db.close();
  }

  expect(listLibraryAssets(file)[0].references).toBe(1);
  expect(deleteLibraryAsset(file, asset.id)).toEqual({
    status: "referenced",
    references: 1,
  });
  expect(libraryAssetPath(file, asset.id)).toBe(path);

  const clean = new DatabaseSync(file);
  try {
    clean.prepare("DELETE FROM credential_certificate WHERE id='ce-1'").run();
  } finally {
    clean.close();
  }

  expect(deleteLibraryAsset(file, asset.id)).toEqual({ status: "deleted" });
  expect(listLibraryAssets(file)).toEqual([]);
  expect(libraryAssetPath(file, asset.id)).toBeNull();
  expect(() => statSync(path as string)).toThrow();
});

test("删除不存在的条目按未找到处理", () => {
  expect(deleteLibraryAsset(file, "不存在的条目")).toEqual({
    status: "not_found",
  });
  expect(deleteLibraryAsset(file, 1)).toEqual({ status: "not_found" });
  expect(libraryAssetPath(file, "不存在的条目")).toBeNull();
});
