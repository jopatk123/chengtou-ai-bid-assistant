import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { BUILTIN_STYLE_TEMPLATES } from "../../apps/desktop/src/main/modules/library/builtin-style-templates";
import {
  listLibraryPerformances,
  saveLibraryPerformance,
} from "../../apps/desktop/src/main/modules/library/performances";
import {
  copyLibraryStyleTemplate,
  deleteLibraryStyleTemplate,
  listLibraryStyleTemplates,
  previewLibraryStyleTemplate,
  saveLibraryStyleTemplate,
} from "../../apps/desktop/src/main/modules/library/style-templates";

let folder: string;
let file: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "chengtou-style-templates-"));
  file = join(folder, "library", "library.db");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const base = structuredClone(BUILTIN_STYLE_TEMPLATES[0].config);
const builtin = BUILTIN_STYLE_TEMPLATES[0];

test("首次打开即有内置模板，内置在前，其余按名称排序", () => {
  expect(listLibraryStyleTemplates(file).map((style) => style.id)).toEqual(
    BUILTIN_STYLE_TEMPLATES.map((template) => template.id),
  );

  saveLibraryStyleTemplate(file, { style: { name: "B 样式", config: base } });
  saveLibraryStyleTemplate(file, { style: { name: "A 样式", config: base } });

  const styles = listLibraryStyleTemplates(file);
  expect(
    styles.slice(0, BUILTIN_STYLE_TEMPLATES.length).map((s) => s.builtin),
  ).toEqual(BUILTIN_STYLE_TEMPLATES.map(() => true));
  expect(
    styles.slice(BUILTIN_STYLE_TEMPLATES.length).map((s) => s.name),
  ).toEqual(["A 样式", "B 样式"]);
});

test("新增、覆盖与版号递增", () => {
  const created = saveLibraryStyleTemplate(file, {
    style: { name: "自定义样式", config: base },
  });
  expect(created).toMatchObject({ status: "saved" });
  if (created.status !== "saved") return;
  expect(created.style).toMatchObject({
    name: "自定义样式",
    builtin: false,
    version: 1,
    config: base,
  });

  const updated = saveLibraryStyleTemplate(file, {
    style: {
      id: created.style.id,
      name: "自定义样式改",
      config: { ...base, body: { ...base.body, sizePt: 14 } },
    },
  });
  expect(updated).toMatchObject({ status: "saved" });
  if (updated.status !== "saved") return;
  expect(updated.style).toMatchObject({
    id: created.style.id,
    name: "自定义样式改",
    version: 2,
  });
  expect(updated.style.config.body.sizePt).toBe(14);
  expect(listLibraryStyleTemplates(file)).toHaveLength(
    BUILTIN_STYLE_TEMPLATES.length + 1,
  );
});

test("内置模板不能编辑或删除，复制后可编辑和删除", () => {
  expect(
    saveLibraryStyleTemplate(file, {
      style: { id: builtin.id, name: "改内置", config: base },
    }),
  ).toEqual({ status: "builtin" });
  expect(deleteLibraryStyleTemplate(file, builtin.id)).toEqual({
    status: "builtin",
  });

  const copied = copyLibraryStyleTemplate(file, builtin.id);
  expect(copied).toMatchObject({ status: "copied" });
  if (copied.status !== "copied") return;
  expect(copied.style).toMatchObject({
    name: `${builtin.name} 副本`,
    builtin: false,
    version: 1,
  });
  expect(copied.style.config).toEqual(builtin.config);

  expect(
    saveLibraryStyleTemplate(file, {
      style: { id: copied.style.id, name: "改副本", config: base },
    }),
  ).toMatchObject({ status: "saved" });
  expect(deleteLibraryStyleTemplate(file, copied.style.id)).toEqual({
    status: "deleted",
  });
  expect(
    listLibraryStyleTemplates(file).some(
      (style) => style.id === copied.style.id,
    ),
  ).toBe(false);
});

test("不合规请求与未知模板都不写入资料库", () => {
  const snapshot = listLibraryStyleTemplates(file);

  expect(
    saveLibraryStyleTemplate(file, { style: { name: "  ", config: base } }),
  ).toEqual({ status: "invalid", reason: "name_required" });
  expect(
    saveLibraryStyleTemplate(file, {
      style: {
        name: "越界样式",
        config: { ...base, body: { ...base.body, sizePt: 100 } },
      },
    }),
  ).toEqual({
    status: "invalid",
    reason: "config_invalid",
    field: "body.sizePt",
  });
  expect(
    saveLibraryStyleTemplate(file, {
      style: { id: "不存在的模板", name: "新样式", config: base },
    }),
  ).toEqual({ status: "not_found" });
  expect(copyLibraryStyleTemplate(file, "不存在的模板")).toEqual({
    status: "not_found",
  });
  expect(copyLibraryStyleTemplate(file, 1)).toEqual({ status: "not_found" });
  expect(deleteLibraryStyleTemplate(file, "  ")).toEqual({
    status: "not_found",
  });

  expect(listLibraryStyleTemplates(file)).toEqual(snapshot);
});

test("内置模板随程序更新覆盖并递增版号", () => {
  listLibraryStyleTemplates(file);
  const db = new DatabaseSync(file);
  try {
    db.prepare(
      "UPDATE style_template SET name=?, config_json=? WHERE id=?",
    ).run("旧版内置", '{"page":{}}', builtin.id);
  } finally {
    db.close();
  }

  const updated = listLibraryStyleTemplates(file).find(
    (style) => style.id === builtin.id,
  );
  expect(updated).toMatchObject({ name: builtin.name, version: 2 });
  expect(updated?.config).toEqual(builtin.config);
});

test("V3 资料库升级到当前版本，样式模板表建立且资信数据仍在", () => {
  saveLibraryPerformance(file, {
    projectName: "旧版录入的业绩",
    clientName: "旧客户",
    amountWan: 120.5,
    completedAt: "2024-05",
    role: "运维",
    proofAssetIds: [],
    description: null,
  });
  const db = new DatabaseSync(file);
  try {
    db.exec("DROP TABLE style_template");
    db.exec("DROP TABLE knowledge_fts");
    db.exec("DROP TABLE knowledge_chunk");
    db.exec("DROP TABLE knowledge_document");
    db.prepare(
      "UPDATE library_meta SET value='3' WHERE key='schema_version'",
    ).run();
  } finally {
    db.close();
  }

  expect(listLibraryStyleTemplates(file).map((style) => style.id)).toEqual(
    BUILTIN_STYLE_TEMPLATES.map((template) => template.id),
  );
  expect(listLibraryPerformances(file)).toMatchObject([
    { projectName: "旧版录入的业绩" },
  ]);
});

function previewFolder() {
  return join(folder, "library", "style-previews");
}

test("预览按当前版号生成并复用，覆盖保存和删除后清理", async () => {
  const created = saveLibraryStyleTemplate(file, {
    style: { name: "自定义样式", config: base },
  });
  if (created.status !== "saved") throw new Error("保存失败");
  const id = created.style.id;

  const first = await previewLibraryStyleTemplate(file, id);
  expect(first).toEqual({
    status: "ready",
    path: join(previewFolder(), `${id}-v1.docx`),
  });
  if (first.status !== "ready") return;
  const generated = statSync(first.path).mtimeMs;
  await previewLibraryStyleTemplate(file, id);
  expect(statSync(first.path).mtimeMs).toBe(generated);

  saveLibraryStyleTemplate(file, {
    style: { id, name: "自定义样式", config: base },
  });
  expect(existsSync(first.path)).toBe(false);
  const second = await previewLibraryStyleTemplate(file, id);
  expect(second).toEqual({
    status: "ready",
    path: join(previewFolder(), `${id}-v2.docx`),
  });

  deleteLibraryStyleTemplate(file, id);
  expect(readdirSync(previewFolder())).toEqual([]);
});

test("内置模板可预览，未知模板和越界路径不生成文件", async () => {
  expect(await previewLibraryStyleTemplate(file, builtin.id)).toEqual({
    status: "ready",
    path: join(previewFolder(), `${builtin.id}-v1.docx`),
  });
  for (const styleId of ["不存在的模板", "../etc", " "]) {
    expect(await previewLibraryStyleTemplate(file, styleId)).toEqual({
      status: "not_found",
    });
  }
  expect(readdirSync(previewFolder())).toEqual([`${builtin.id}-v1.docx`]);
});

test("复制模板不带预览，复制后按自己的版号生成", async () => {
  await previewLibraryStyleTemplate(file, builtin.id);
  const copied = copyLibraryStyleTemplate(file, builtin.id);
  if (copied.status !== "copied") throw new Error("复制失败");
  const result = await previewLibraryStyleTemplate(file, copied.style.id);
  expect(result).toEqual({
    status: "ready",
    path: join(previewFolder(), `${copied.style.id}-v1.docx`),
  });
  expect(readdirSync(previewFolder()).sort()).toEqual(
    [`${builtin.id}-v1.docx`, `${copied.style.id}-v1.docx`].sort(),
  );
});

test("并发预览返回同一完整文件，手改预览后按模板恢复", async () => {
  const results = await Promise.all(
    Array.from({ length: 3 }, () =>
      previewLibraryStyleTemplate(file, builtin.id),
    ),
  );
  const first = results[0];
  if (first.status !== "ready") throw new Error("预览失败");
  expect(
    results.every((r) => r.status === "ready" && r.path === first.path),
  ).toBe(true);
  const original = readFileSync(first.path);
  writeFileSync(first.path, Buffer.alloc(original.length));
  await previewLibraryStyleTemplate(file, builtin.id);
  expect(readFileSync(first.path)).toEqual(original);
  expect(readdirSync(previewFolder())).toHaveLength(1);
});

test("预览目录指向外部时拒绝打开和清理，模板仍可正常删除", async () => {
  const result = copyLibraryStyleTemplate(file, builtin.id);
  if (result.status !== "copied") throw new Error("复制失败");
  const external = join(folder, "external");
  mkdirSync(external);
  symlinkSync(external, previewFolder(), "dir");
  const path = join(external, result.style.id + "-v1.docx");
  writeFileSync(path, "保留");
  await expect(
    previewLibraryStyleTemplate(file, result.style.id),
  ).rejects.toThrow("预览目录无效");
  expect(deleteLibraryStyleTemplate(file, result.style.id)).toEqual({
    status: "deleted",
  });
  expect(readFileSync(path, "utf8")).toBe("保留");
});
