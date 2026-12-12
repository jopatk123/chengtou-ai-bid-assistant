import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  addLibraryAssets,
  listLibraryAssets,
} from "../../apps/desktop/src/main/modules/library/assets";
import { LIBRARY_SCHEMA_VERSION } from "../../apps/desktop/src/main/modules/library/library-schema";
import {
  deleteLibraryPerformance,
  listLibraryPerformances,
  saveLibraryPerformance,
} from "../../apps/desktop/src/main/modules/library/performances";

let folder: string;
let file: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "chengtou-performances-"));
  file = join(folder, "library", "library.db");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const base = {
  projectName: "仓山区城市道路照明设施运维服务",
  clientName: "福州市仓山区城市管理局",
  amountWan: 986,
  completedAt: "2025-03",
  role: "总承包",
  proofAssetIds: [] as string[],
  description: null,
};

function importAsset(name: string, content: string): string {
  const source = join(folder, "source");
  mkdirSync(source, { recursive: true });
  const path = join(source, name);
  writeFileSync(path, content);
  const result = addLibraryAssets(file, {
    kind: "业绩证明",
    tags: [],
    paths: [path],
  });
  if (result.status !== "imported") throw new Error("导入应成功");
  return result.assets[0].id;
}

test("新增、覆盖与列表：省略 ID 新增，填写 ID 覆盖同一条目", () => {
  const created = saveLibraryPerformance(file, base);
  expect(created).toMatchObject({ status: "saved" });
  if (created.status !== "saved") return;
  expect(created.performance).toMatchObject({
    projectName: base.projectName,
    clientName: "福州市仓山区城市管理局",
    amountWan: 986,
    completedAt: "2025-03",
    role: "总承包",
    proofAssetIds: [],
    description: null,
  });

  const updated = saveLibraryPerformance(file, {
    ...base,
    id: created.performance.id,
    amountWan: null,
    completedAt: null,
    clientName: null,
  });
  expect(updated).toMatchObject({ status: "saved" });
  if (updated.status !== "saved") return;
  expect(updated.performance).toMatchObject({
    id: created.performance.id,
    amountWan: null,
    completedAt: null,
    clientName: null,
  });

  expect(listLibraryPerformances(file)).toHaveLength(1);
});

test("列表按完成时间倒序，未填写时间的条目排在最后", () => {
  saveLibraryPerformance(file, {
    ...base,
    projectName: "未填时间",
    completedAt: null,
  });
  saveLibraryPerformance(file, {
    ...base,
    projectName: "较早",
    completedAt: "2023-06",
  });
  saveLibraryPerformance(file, {
    ...base,
    projectName: "较晚",
    completedAt: "2025-03",
  });

  expect(listLibraryPerformances(file).map((row) => row.projectName)).toEqual([
    "较晚",
    "较早",
    "未填时间",
  ]);
});

test("关联证明图片后引用数增加，删除业绩只解除引用不删图片", () => {
  const assetId = importAsset("合同首页.pdf", "合同内容");
  const saved = saveLibraryPerformance(file, {
    ...base,
    proofAssetIds: [assetId],
  });
  expect(saved.status).toBe("saved");
  expect(listLibraryAssets(file)[0].references).toBe(1);

  if (saved.status !== "saved") return;
  expect(deleteLibraryPerformance(file, saved.performance.id)).toEqual({
    status: "deleted",
  });
  expect(listLibraryPerformances(file)).toEqual([]);
  expect(listLibraryAssets(file)).toMatchObject([
    { id: assetId, references: 0 },
  ]);
});

test("不合规请求、未知图片与未知条目都不写入资料库", () => {
  const saved = saveLibraryPerformance(file, base);
  if (saved.status !== "saved") throw new Error("保存应成功");
  const snapshot = listLibraryPerformances(file);

  expect(saveLibraryPerformance(file, { ...base, projectName: "  " })).toEqual({
    status: "invalid",
    reason: "name_required",
  });
  expect(saveLibraryPerformance(file, { ...base, amountWan: -1 })).toEqual({
    status: "invalid",
    reason: "number_invalid",
  });
  expect(
    saveLibraryPerformance(file, { ...base, completedAt: "2025-03-01" }),
  ).toEqual({ status: "invalid", reason: "date_invalid" });
  expect(
    saveLibraryPerformance(file, { ...base, proofAssetIds: ["不存在的图片"] }),
  ).toEqual({ status: "invalid", reason: "unknown_asset" });
  expect(saveLibraryPerformance(file, { ...base, id: "不存在的条目" })).toEqual(
    { status: "not_found" },
  );

  expect(listLibraryPerformances(file)).toEqual(snapshot);
});

test("删除不存在的条目按未找到处理", () => {
  expect(deleteLibraryPerformance(file, "不存在的条目")).toEqual({
    status: "not_found",
  });
  expect(deleteLibraryPerformance(file, 1)).toEqual({ status: "not_found" });
  expect(deleteLibraryPerformance(file, "  ")).toEqual({ status: "not_found" });
});

test("V2 资料库升级到当前版本，业绩时间列改名后原数据仍在", () => {
  saveLibraryPerformance(file, base);
  mkdirSync(join(folder, "library"), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    // 模拟 V2 库：V2 之后新增的表和列都不能存在，否则升级会重复建表。
    db.exec("DROP TABLE style_template");
    db.exec("DROP TABLE knowledge_fts");
    db.exec("DROP TABLE knowledge_chunk");
    db.exec("DROP TABLE knowledge_document");
    db.exec(
      "ALTER TABLE credential_performance RENAME COLUMN completed_at TO signed_at",
    );
    db.prepare(
      "UPDATE library_meta SET value='2' WHERE key='schema_version'",
    ).run();
    db.prepare(
      `INSERT INTO credential_performance (
         id, project_name, client_name, amount, signed_at, role,
         description, proof_asset_ids_json, updated_at
       ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).run(
      "pf-old",
      "旧版录入的业绩",
      "旧客户",
      120.5,
      "2024-05",
      "运维",
      null,
      "[]",
      "2026-01-01T00:00:00.000Z",
    );
  } finally {
    db.close();
  }

  expect(
    listLibraryPerformances(file).map((row) => ({
      id: row.id,
      completedAt: row.completedAt,
      amountWan: row.amountWan,
    })),
  ).toEqual([
    { id: expect.any(String), completedAt: "2025-03", amountWan: 986 },
    { id: "pf-old", completedAt: "2024-05", amountWan: 120.5 },
  ]);

  const upgraded = new DatabaseSync(file);
  try {
    expect(
      upgraded
        .prepare("SELECT value FROM library_meta WHERE key='schema_version'")
        .get()?.value,
    ).toBe(String(LIBRARY_SCHEMA_VERSION));
  } finally {
    upgraded.close();
  }
});
