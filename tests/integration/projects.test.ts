import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { ProjectStore } from "../../apps/desktop/src/main/projects";

let root: string;
let elsewhere: string;
let registry: string;
let trash: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "bid-projects-"));
  elsewhere = mkdtempSync(join(tmpdir(), "bid-elsewhere-"));
  registry = join(root, "config", "project-folders.json");
  trash = mkdtempSync(join(tmpdir(), "bid-trash-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(elsewhere, { recursive: true, force: true });
  rmSync(trash, { recursive: true, force: true });
});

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
test("自选保存位置的项目记在注册表里，重启后仍能列出和打开", () => {
  const store = new ProjectStore(root, registry);
  const project = store.create("外置项目", elsewhere);
  expect(existsSync(join(elsewhere, project.id, "project.db"))).toBe(true);
  expect(readdirSync(root)).toEqual(["config"]);
  expect(store.projectFolder(project.id)).toBe(join(elsewhere, project.id));

  const reopened = new ProjectStore(root, registry);
  expect(reopened.list().map((item) => item.id)).toEqual([project.id]);
  expect(reopened.open(project.id)).toEqual(project);
});
test("没有注册表时拒绝自选保存位置", () => {
  const store = new ProjectStore(root);
  expect(() => store.create("外置项目", elsewhere)).toThrow(
    "当前不支持自定义保存位置",
  );
  expect(readdirSync(elsewhere)).toEqual([]);
});
test("保存位置不存在或不是文件夹时报错且不留残留", () => {
  const store = new ProjectStore(root, registry);
  expect(() => store.create("外置项目", join(elsewhere, "缺失"))).toThrow(
    "保存位置不存在或不是文件夹",
  );
  writeFileSync(join(elsewhere, "文件.txt"), "");
  expect(() => store.create("外置项目", join(elsewhere, "文件.txt"))).toThrow(
    "保存位置不存在或不是文件夹",
  );
  expect(readdirSync(elsewhere)).toEqual(["文件.txt"]);
});
test("从文件夹打开搬走的项目并记住新位置", () => {
  const store = new ProjectStore(root, registry);
  const created = store.create("搬走项目");
  const moved = join(elsewhere, "renamed");
  renameSync(join(root, created.id), moved);
  expect(() => store.projectFolder(created.id)).toThrow("项目目录不存在");

  const opened = store.openFromFolder(moved);
  expect(opened).toEqual({ kind: "opened", project: created });
  expect(store.projectFolder(created.id)).toBe(moved);
  expect(new ProjectStore(root, registry).list()).toEqual([created]);
});
test("所选文件夹不是项目目录时拒绝打开", () => {
  const store = new ProjectStore(root, registry);
  expect(() => store.openFromFolder(elsewhere)).toThrow(
    "所选文件夹不是项目目录",
  );
  mkdirSync(join(elsewhere, "project.db"));
  expect(() => store.openFromFolder(elsewhere)).toThrow(
    "所选文件夹不是项目目录",
  );
  expect(existsSync(registry)).toBe(false);
});
test("注册表损坏时仍能列出默认目录里的项目", () => {
  const store = new ProjectStore(root, registry);
  const project = store.create("默认项目");
  mkdirSync(join(root, "config"), { recursive: true });
  writeFileSync(registry, "{ 不是数组");
  expect(store.list().map((item) => item.id)).toEqual([project.id]);
});

test("归档只改状态，文件夹不动且仍可打开", () => {
  const store = new ProjectStore(root);
  const project = store.create("归档项目");
  store.archive(project.id, true);
  const [archived] = store.list();
  expect(archived.archived).toBe(true);
  expect(archived.updatedAt).toBe(project.updatedAt);
  expect(existsSync(join(root, project.id, "project.db"))).toBe(true);
  expect(store.open(project.id)?.archived).toBe(true);

  store.archive(project.id, false);
  expect(store.list()[0].archived).toBe(false);
  expect(() => store.archive("../", true)).toThrow("项目编号无效");
  expect(() => store.archive(randomUUID(), true)).toThrow("项目目录不存在");
});

test("移入回收站需二次确认，移回项目目录后可以重新打开", () => {
  const store = new ProjectStore(root, registry, trash);
  const project = store.create("回收站项目");
  expect(() => store.remove(project.id, false)).toThrow("二次确认");
  expect(store.list()).toHaveLength(1);

  store.remove(project.id, true);
  expect(store.list()).toEqual([]);
  expect(existsSync(join(root, project.id))).toBe(false);
  expect(existsSync(join(trash, project.id, "project.db"))).toBe(true);

  renameSync(join(trash, project.id), join(root, project.id));
  expect(store.list().map((item) => item.id)).toEqual([project.id]);
  expect(store.open(project.id)).toEqual(project);
});
test("自选位置的项目移入回收站后不再登记，回收站已有同名项目时拒绝", () => {
  const store = new ProjectStore(root, registry, trash);
  const project = store.create("外置回收站项目", elsewhere);
  store.remove(project.id, true);
  expect(existsSync(join(elsewhere, project.id))).toBe(false);
  expect(store.list()).toEqual([]);
  expect(() => store.projectFolder(project.id)).toThrow("项目目录不存在");

  const second = store.create("第二个项目");
  mkdirSync(join(trash, second.id), { recursive: true });
  expect(() => store.remove(second.id, true)).toThrow("回收站中已有同名项目");
  expect(store.list().map((item) => item.id)).toEqual([second.id]);
});
test("没有回收站目录时拒绝移入回收站", () => {
  const store = new ProjectStore(root, registry);
  const project = store.create("无回收站项目");
  expect(() => store.remove(project.id, true)).toThrow("当前不支持回收站");
  expect(store.list()).toHaveLength(1);
});

test("重命名只改名称和最后修改时间，清单与数据库保持一致", () => {
  const store = new ProjectStore(root);
  const project = store.create("旧名称");
  store.rename(project.id, "  新名称  ");
  const [renamed] = store.list();
  expect(renamed.name).toBe("新名称");
  expect(renamed.id).toBe(project.id);
  expect(renamed.updatedAt >= project.updatedAt).toBe(true);
  expect(renamed.steps).toEqual(project.steps);
  expect(
    JSON.parse(
      readFileSync(join(root, project.id, "manifest.json"), "utf8"),
    ) as unknown,
  ).toEqual({ id: project.id, name: "新名称", mode: "technical" });
  expect(store.open(project.id)?.name).toBe("新名称");
});
test("空白名称不重命名，未知项目拒绝", () => {
  const store = new ProjectStore(root);
  const project = store.create("保持原名");
  expect(() => store.rename(project.id, "   ")).toThrow("项目名称");
  expect(() => store.rename(randomUUID(), "新名称")).toThrow("项目目录不存在");
  expect(store.list()[0].name).toBe("保持原名");
});

test("应用内复制换新编号，副本与原项目互不影响", () => {
  const store = new ProjectStore(root);
  const project = store.create("复制源");
  writeFileSync(join(root, project.id, "sources/originals/a.docx"), "原件");
  const copy = store.copy(project.id);
  expect(copy.id).not.toBe(project.id);
  expect(copy.name).toBe("复制源 副本");
  expect(copy.steps).toEqual(project.steps);
  expect(existsSync(join(root, copy.id, "sources/originals/a.docx"))).toBe(
    true,
  );
  expect(
    JSON.parse(
      readFileSync(join(root, copy.id, "manifest.json"), "utf8"),
    ) as unknown,
  ).toEqual({ id: copy.id, name: "复制源 副本", mode: "technical" });
  expect(
    store
      .list()
      .map((item) => item.id)
      .sort(),
  ).toEqual([project.id, copy.id].sort());

  store.rename(copy.id, "副本改名");
  expect(
    store
      .list()
      .map((item) => item.name)
      .sort(),
  ).toEqual(["复制源", "副本改名"].sort());
  expect(readdirSync(root).filter((name) => name.startsWith("."))).toEqual([]);
});
test("复制到自选位置并登记，保存位置在项目文件夹内部时拒绝", () => {
  const store = new ProjectStore(root, registry);
  const project = store.create("外置复制源");
  const copy = store.copy(project.id, elsewhere);
  expect(store.projectFolder(copy.id)).toBe(join(elsewhere, copy.id));
  expect(new ProjectStore(root, registry).list()).toHaveLength(2);

  expect(() =>
    store.copy(project.id, join(root, project.id, "sources")),
  ).toThrow("保存位置不能放在项目文件夹内部");
  expect(() => store.copy(project.id, join(root, project.id))).toThrow(
    "保存位置不能放在项目文件夹内部",
  );
  expect(
    readdirSync(join(root, project.id)).filter((name) => name.startsWith(".")),
  ).toEqual([]);
});
test("副本里仍在运行的模型请求和批次记为中断，原项目保持运行", () => {
  const store = new ProjectStore(root);
  const project = store.create("运行中项目");
  const now = new Date().toISOString();
  const db = new DatabaseSync(join(root, project.id, "project.db"));
  try {
    db.exec("PRAGMA foreign_keys=OFF");
    db.prepare(
      `INSERT INTO section_model_run
       (id,chapter_id,plan_id,input_key,request_key,worker_id,worker_pid,expires_at,status,model,request_json,started_at)
       VALUES('run-1','chapter-1','plan-1','input','request','worker',4242,?,'running','model','{}',?)`,
    ).run(Date.now() + 600_000, now);
    db.prepare(
      `INSERT INTO section_batch(id,settings_revision,concurrency,status,model,created_at,updated_at)
       VALUES('batch-1','revision',1,'running','model',?,?)`,
    ).run(now, now);
    db.prepare(
      `INSERT INTO section_batch_item(batch_id,position,chapter_id,chapter_number,chapter_title,review_key,status)
       VALUES('batch-1',1,'chapter-1','1','第一章','key','running')`,
    ).run();
  } finally {
    db.close();
  }

  const copy = store.copy(project.id);
  const copied = new DatabaseSync(join(root, copy.id, "project.db"), {
    readOnly: true,
  });
  try {
    expect(
      copied
        .prepare(
          "SELECT status,finished_at FROM section_model_run WHERE id='run-1'",
        )
        .get(),
    ).toMatchObject({ status: "interrupted" });
    expect(
      copied
        .prepare("SELECT status FROM section_batch WHERE id='batch-1'")
        .get(),
    ).toMatchObject({ status: "interrupted" });
    expect(
      copied
        .prepare(
          "SELECT status FROM section_batch_item WHERE batch_id='batch-1'",
        )
        .get(),
    ).toMatchObject({ status: "interrupted" });
  } finally {
    copied.close();
  }

  const original = new DatabaseSync(join(root, project.id, "project.db"), {
    readOnly: true,
  });
  try {
    expect(
      original
        .prepare("SELECT status FROM section_model_run WHERE id='run-1'")
        .get(),
    ).toMatchObject({ status: "running" });
    expect(
      original
        .prepare("SELECT status FROM section_batch WHERE id='batch-1'")
        .get(),
    ).toMatchObject({ status: "running" });
  } finally {
    original.close();
  }
});
test("手工复制的文件夹编号重复时按副本打开，原项目仍在原处", () => {
  const store = new ProjectStore(root, registry);
  const project = store.create("手工副本源");
  const manual = join(elsewhere, "手工副本");
  cpSync(join(root, project.id), manual, { recursive: true });

  expect(store.openFromFolder(manual)).toEqual({
    kind: "conflict",
    folder: manual,
    name: "手工副本源",
  });
  expect(store.list().map((item) => item.id)).toEqual([project.id]);

  const copy = store.openFolderAsCopy(manual);
  expect(copy.id).not.toBe(project.id);
  expect(copy.name).toBe("手工副本源 副本");
  expect(store.projectFolder(copy.id)).toBe(manual);
  expect(store.projectFolder(project.id)).toBe(join(root, project.id));
  expect(new ProjectStore(root, registry).list()).toHaveLength(2);
  expect(store.open(project.id)?.name).toBe("手工副本源");
});
test("落在默认目录且沿用旧编号的副本同步改名，避免原项目被顶掉", () => {
  const store = new ProjectStore(root, registry);
  const project = store.create("目录内副本源", elsewhere);
  const manual = join(root, project.id);
  cpSync(join(elsewhere, project.id), manual, { recursive: true });

  expect(store.projectFolder(project.id)).toBe(join(elsewhere, project.id));
  expect(store.openFromFolder(manual).kind).toBe("conflict");
  const copy = store.openFolderAsCopy(manual);
  expect(copy.id).not.toBe(project.id);
  expect(existsSync(manual)).toBe(false);
  expect(existsSync(join(root, copy.id, "project.db"))).toBe(true);
  expect(store.projectFolder(project.id)).toBe(join(elsewhere, project.id));
  expect(
    store
      .list()
      .map((item) => item.id)
      .sort(),
  ).toEqual([project.id, copy.id].sort());
});

test("同一项目的目录别名不会触发副本改号", () => {
  const store = new ProjectStore(root, registry);
  const project = store.create("原件");
  const alias = join(elsewhere, "项目别名");
  symlinkSync(store.projectFolder(project.id), alias, "junction");
  expect(store.openFromFolder(alias)).toEqual({ kind: "opened", project });
  expect(() => store.openFolderAsCopy(alias)).toThrow("没有项目编号冲突");
  expect(() => store.copy(project.id, alias)).toThrow("项目文件夹内部");
  expect(store.open(project.id)).toEqual(project);
});

test("清单无法更新时重命名和手工副本改号一同回滚", () => {
  const store = new ProjectStore(root, registry);
  const project = store.create("原名");
  const folder = store.projectFolder(project.id);
  rmSync(join(folder, "manifest.json"));
  mkdirSync(join(folder, "manifest.json"));
  expect(() => store.rename(project.id, "新名")).toThrow();
  expect(store.open(project.id)).toEqual(project);

  const manual = join(elsewhere, "副本");
  cpSync(folder, manual, { recursive: true });
  expect(() => store.openFolderAsCopy(manual)).toThrow();
  expect(store.openFromFolder(manual)).toEqual({
    kind: "conflict",
    folder: manual,
    name: "原名",
  });
  expect(readdirSync(manual).filter((name) => name.endsWith(".tmp"))).toEqual(
    [],
  );
});
