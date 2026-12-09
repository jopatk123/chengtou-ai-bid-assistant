import { mkdtempSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "bid-projects-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("同名项目独立保存，重新读取以数据库为准", () => {
  const store = new ProjectStore(root);
  const first = store.create(" 项目甲 ");
  const second = store.create("项目甲");
  expect(first.id).not.toBe(second.id);
  writeFileSync(join(root, first.id, "manifest.json"), '{"name":"旧名称"}');
  const reopened = new ProjectStore(root);
  expect(reopened.list()).toHaveLength(2);
  expect(reopened.open(first.id)).toEqual(first);
  expect(first.name).toBe("项目甲");
  expect(Object.values(first.steps)).toEqual(Array(6).fill("not_started"));
});
test("空白名称不产生目录，打开入口拒绝路径", () => {
  const store = new ProjectStore(root);
  expect(() => store.create("  ")).toThrow("项目名称");
  expect(readdirSync(root)).toEqual([]);
  expect(store.open("../")).toBeNull();
});
