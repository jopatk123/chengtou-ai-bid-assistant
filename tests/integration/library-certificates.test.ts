import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  addLibraryAssets,
  listLibraryAssets,
} from "../../apps/desktop/src/main/modules/library/assets";
import {
  deleteLibraryCertificate,
  listLibraryCertificates,
  saveLibraryCertificate,
} from "../../apps/desktop/src/main/modules/library/certificates";

let folder: string;
let file: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "chengtou-certificates-"));
  file = join(folder, "library", "library.db");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const base = {
  name: "城市及道路照明工程专业承包一级",
  number: "D235001",
  issuer: "福建省住房和城乡建设厅",
  validFrom: "2023-07-01",
  validUntil: "2028-06-30",
  category: "施工资质",
  imageAssetIds: [] as string[],
  notes: null,
};

function importAsset(name: string, content: string): string {
  const source = join(folder, "source");
  mkdirSync(source, { recursive: true });
  const path = join(source, name);
  writeFileSync(path, content);
  const result = addLibraryAssets(file, {
    kind: "资质证书",
    tags: [],
    paths: [path],
  });
  if (result.status !== "imported") throw new Error("导入应成功");
  return result.assets[0].id;
}

test("新增、覆盖与列表：省略 ID 新增，填写 ID 覆盖同一条目", () => {
  const created = saveLibraryCertificate(file, base);
  expect(created).toMatchObject({ status: "saved" });
  if (created.status !== "saved") return;
  expect(created.certificate).toMatchObject({
    name: base.name,
    number: "D235001",
    validFrom: "2023-07-01",
    validUntil: "2028-06-30",
    imageAssetIds: [],
    notes: null,
  });

  const second = saveLibraryCertificate(file, {
    ...base,
    name: "质量管理体系认证（ISO 9001）",
  });
  expect(second.status).toBe("saved");

  const updated = saveLibraryCertificate(file, {
    ...base,
    id: created.certificate.id,
    number: null,
    validUntil: "2030-06-30",
    notes: "延期换证",
  });
  expect(updated).toMatchObject({ status: "saved" });
  if (updated.status !== "saved") return;
  expect(updated.certificate).toMatchObject({
    id: created.certificate.id,
    number: null,
    validUntil: "2030-06-30",
    notes: "延期换证",
  });

  const rows = listLibraryCertificates(file);
  expect(rows).toHaveLength(2);
  expect(rows.map((row) => row.name)).toEqual([
    "城市及道路照明工程专业承包一级",
    "质量管理体系认证（ISO 9001）",
  ]);
});

test("关联图片后引用数增加，删除证书只解除引用不删图片", () => {
  const assetId = importAsset("正本.png", "证书图片内容");
  const saved = saveLibraryCertificate(file, {
    ...base,
    imageAssetIds: [assetId],
  });
  expect(saved.status).toBe("saved");
  expect(listLibraryAssets(file)[0].references).toBe(1);

  if (saved.status !== "saved") return;
  expect(deleteLibraryCertificate(file, saved.certificate.id)).toEqual({
    status: "deleted",
  });
  expect(listLibraryCertificates(file)).toEqual([]);
  expect(listLibraryAssets(file)).toMatchObject([
    { id: assetId, references: 0 },
  ]);
});

test("不合规请求、未知图片与未知条目都不写入资料库", () => {
  const saved = saveLibraryCertificate(file, base);
  if (saved.status !== "saved") throw new Error("保存应成功");
  const snapshot = listLibraryCertificates(file);

  expect(saveLibraryCertificate(file, { ...base, name: "  " })).toEqual({
    status: "invalid",
    reason: "name_required",
  });
  expect(
    saveLibraryCertificate(file, { ...base, validUntil: "2028-02-30" }),
  ).toEqual({ status: "invalid", reason: "date_invalid" });
  expect(
    saveLibraryCertificate(file, { ...base, imageAssetIds: ["不存在的图片"] }),
  ).toEqual({ status: "invalid", reason: "unknown_asset" });
  expect(saveLibraryCertificate(file, { ...base, id: "不存在的条目" })).toEqual(
    {
      status: "not_found",
    },
  );

  expect(listLibraryCertificates(file)).toEqual(snapshot);
});

test("删除不存在的条目按未找到处理", () => {
  expect(deleteLibraryCertificate(file, "不存在的条目")).toEqual({
    status: "not_found",
  });
  expect(deleteLibraryCertificate(file, 1)).toEqual({ status: "not_found" });
  expect(deleteLibraryCertificate(file, "  ")).toEqual({ status: "not_found" });
});
