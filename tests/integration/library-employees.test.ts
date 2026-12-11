import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import {
  addLibraryAssets,
  listLibraryAssets,
} from "../../apps/desktop/src/main/modules/library/assets";
import {
  deleteLibraryEmployee,
  listLibraryEmployees,
  saveLibraryEmployee,
} from "../../apps/desktop/src/main/modules/library/employees";

let folder: string;
let file: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "chengtou-employees-"));
  file = join(folder, "library", "library.db");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const idCardNo = "350102199001012046";
const phone = "13800132046";

const base = {
  name: "张伟",
  role: "项目负责人",
  title: "电气工程高级工程师",
  education: "本科",
  major: "电气工程及其自动化",
  yearsExperience: 14,
  certificates: ["一级建造师（机电）"],
  photoAssetId: null as string | null,
  bio: null,
};

function importAsset(name: string, content: string): string {
  const source = join(folder, "source");
  mkdirSync(source, { recursive: true });
  const path = join(source, name);
  writeFileSync(path, content);
  const result = addLibraryAssets(file, {
    kind: "人员照片",
    tags: [],
    paths: [path],
  });
  if (result.status !== "imported") throw new Error("导入应成功");
  return result.assets[0].id;
}

test("敏感字段只回显脱敏值，省略保留、null 清除、非空字符串替换", () => {
  const created = saveLibraryEmployee(file, {
    ...base,
    idCardNo,
    phone,
    email: "zhangwei@fj2j.cn",
  });
  expect(created.status).toBe("saved");
  if (created.status !== "saved") return;
  expect(created.employee).toMatchObject({
    name: "张伟",
    yearsExperience: 14,
    certificates: ["一级建造师（机电）"],
    idCardNo: { masked: "3501**********2046" },
    // 不足 12 个字符时全部遮蔽。
    phone: { masked: "***********" },
    email: { masked: "zhan********j.cn" },
  });
  expect(JSON.stringify(created.employee)).not.toContain(idCardNo);
  expect(JSON.stringify(created.employee)).not.toContain(phone);

  const updated = saveLibraryEmployee(file, {
    ...base,
    id: created.employee.id,
    phone: null,
    yearsExperience: 15,
  });
  expect(updated.status).toBe("saved");
  if (updated.status !== "saved") return;
  expect(updated.employee).toMatchObject({
    yearsExperience: 15,
    phone: null,
    // 省略的敏感字段保留原值。
    idCardNo: { masked: "3501**********2046" },
  });

  expect(listLibraryEmployees(file)).toHaveLength(1);
});

test("关联照片后引用数增加，删除员工只解除引用不删照片", () => {
  const assetId = importAsset("张伟.jpg", "照片内容");
  const saved = saveLibraryEmployee(file, { ...base, photoAssetId: assetId });
  expect(saved.status).toBe("saved");
  expect(listLibraryAssets(file)[0].references).toBe(1);

  if (saved.status !== "saved") return;
  expect(deleteLibraryEmployee(file, saved.employee.id)).toEqual({
    status: "deleted",
  });
  expect(listLibraryEmployees(file)).toEqual([]);
  expect(listLibraryAssets(file)).toMatchObject([
    { id: assetId, references: 0 },
  ]);
});

test("不合规请求、未知照片与未知条目都不写入资料库", () => {
  const saved = saveLibraryEmployee(file, base);
  if (saved.status !== "saved") throw new Error("保存应成功");
  const snapshot = listLibraryEmployees(file);

  expect(saveLibraryEmployee(file, { ...base, name: "  " })).toEqual({
    status: "invalid",
    reason: "name_required",
  });
  expect(saveLibraryEmployee(file, { ...base, yearsExperience: -1 })).toEqual({
    status: "invalid",
    reason: "number_invalid",
  });
  expect(saveLibraryEmployee(file, { ...base, phone: "  " })).toEqual({
    status: "invalid",
    reason: "empty_sensitive",
  });
  expect(
    saveLibraryEmployee(file, { ...base, photoAssetId: "不存在的照片" }),
  ).toEqual({ status: "invalid", reason: "unknown_asset" });
  expect(saveLibraryEmployee(file, { ...base, id: "不存在的条目" })).toEqual({
    status: "not_found",
  });

  expect(listLibraryEmployees(file)).toEqual(snapshot);
});

test("删除不存在的条目按未找到处理", () => {
  expect(deleteLibraryEmployee(file, "不存在的条目")).toEqual({
    status: "not_found",
  });
  expect(deleteLibraryEmployee(file, 1)).toEqual({ status: "not_found" });
});
