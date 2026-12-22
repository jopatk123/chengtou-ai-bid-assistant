import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import type {
  CopyStyleTemplateResult,
  DeleteStyleTemplateResult,
  PreviewStyleTemplateResult,
  SaveStyleTemplateResult,
  StyleTemplate,
  StyleTemplateConfig,
} from "@chengtou/contracts";
import { buildStylePreviewDocx } from "../template/style-preview-docx";
import { BUILTIN_STYLE_TEMPLATES } from "./builtin-style-templates";
import { entryId, MAX_NAME_LENGTH } from "./field-rules";
import { withLibrary } from "./library-db";
import { normalizeSaveStyleTemplateRequest } from "./style-template-request";

const COLUMNS =
  "id, name, config_json, builtin, version, created_at, updated_at FROM style_template";

const COPY_SUFFIX = " 副本";
const PREVIEW_FOLDER = "style-previews";
/** 模板编号只由内置常量或 UUID 组成；拼路径前再核对一次。 */
const PREVIEW_ID = /^[A-Za-z0-9-]+$/;
const PREVIEW_NAME = /^([A-Za-z0-9-]+)-v(\d+)\.docx$/;

type SaveOutcome = SaveStyleTemplateResult & {
  replacedVersion?: number | null;
};

function readStyle(row: Record<string, unknown>): StyleTemplate {
  return {
    id: String(row.id),
    name: String(row.name),
    builtin: Number(row.builtin) === 1,
    config: JSON.parse(String(row.config_json)) as StyleTemplateConfig,
    version: Number(row.version),
    updatedAt: String(row.updated_at),
  };
}

/**
 * 内置模板以代码为准：缺行时补齐，名称或配置随程序更新后覆盖并递增版号。
 * 历史导出快照自带配置，覆盖内置行不影响旧快照重导。
 */
function syncBuiltinStyleTemplates(db: DatabaseSync) {
  const select = db.prepare(
    "SELECT name, config_json FROM style_template WHERE id=?",
  );
  const insert = db.prepare(
    `INSERT INTO style_template (id, name, config_json, builtin, version, created_at, updated_at)
     VALUES (?,?,?,1,1,?,?)`,
  );
  const update = db.prepare(
    "UPDATE style_template SET name=?, config_json=?, version=version+1, updated_at=? WHERE id=?",
  );
  const now = new Date().toISOString();
  for (const builtin of BUILTIN_STYLE_TEMPLATES) {
    const row = select.get(builtin.id);
    if (!row) {
      insert.run(
        builtin.id,
        builtin.name,
        JSON.stringify(builtin.config),
        now,
        now,
      );
      continue;
    }
    const unchanged =
      String(row.name) === builtin.name &&
      isDeepStrictEqual(JSON.parse(String(row.config_json)), builtin.config);
    if (!unchanged)
      update.run(builtin.name, JSON.stringify(builtin.config), now, builtin.id);
  }
}

/**
 * 预览文件名带版号：模板每次保存都换新文件，旧文件由保存和删除清理。
 * 不指定版号时清理该模板的全部预览。
 */
function removeStylePreviews(file: string, styleId: string, version?: number) {
  if (!PREVIEW_ID.test(styleId)) return;
  const folder = join(dirname(file), PREVIEW_FOLDER);
  // 资料库事务已经提交。预览被办公软件占用时，不应把保存或删除误报为失败。
  try {
    if (!lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) return;
    for (const name of readdirSync(folder)) {
      const match = PREVIEW_NAME.exec(name);
      if (!match || match[1] !== styleId) continue;
      if (version !== undefined && Number(match[2]) !== version) continue;
      const path = join(folder, name);
      if (lstatSync(path, { throwIfNoEntry: false })?.isFile())
        rmSync(path, { force: true });
    }
  } catch (error) {
    console.warn(
      "样式已更新，旧预览未能清理。",
      (error as NodeJS.ErrnoException).code,
    );
  }
}

/** 内置模板在前，其余按名称排序。 */
export function listLibraryStyleTemplates(file: string): StyleTemplate[] {
  return withLibrary(file, (db) => {
    syncBuiltinStyleTemplates(db);
    return db
      .prepare(`SELECT ${COLUMNS} ORDER BY builtin DESC, name, id`)
      .all()
      .map(readStyle);
  });
}

export function readLibraryStyleTemplate(
  file: string,
  styleId: unknown,
): StyleTemplate | null {
  const id = entryId(styleId);
  if (!id) return null;
  return withLibrary(file, (db) => {
    syncBuiltinStyleTemplates(db);
    const row = db.prepare(`SELECT ${COLUMNS} WHERE id=?`).get(id);
    return row ? readStyle(row) : null;
  });
}

export function saveLibraryStyleTemplate(
  file: string,
  request: unknown,
): SaveStyleTemplateResult {
  const normalized = normalizeSaveStyleTemplateRequest(request);
  if (normalized.status === "invalid") return normalized;
  const { style } = normalized;
  const config = JSON.stringify(style.config);
  const now = new Date().toISOString();
  const result: SaveOutcome = withLibrary(file, (db) => {
    syncBuiltinStyleTemplates(db);
    const id = style.id ?? randomUUID();
    let replacedVersion: number | null = null;
    if (style.id) {
      const existing = db
        .prepare("SELECT builtin, version FROM style_template WHERE id=?")
        .get(style.id);
      if (!existing) return { status: "not_found" };
      if (Number(existing.builtin) === 1) return { status: "builtin" };
      replacedVersion = Number(existing.version);
      db.prepare(
        "UPDATE style_template SET name=?, config_json=?, version=version+1, updated_at=? WHERE id=?",
      ).run(style.name, config, now, id);
    } else {
      db.prepare(
        `INSERT INTO style_template (id, name, config_json, builtin, version, created_at, updated_at)
         VALUES (?,?,?,0,1,?,?)`,
      ).run(id, style.name, config, now, now);
    }
    const saved = db.prepare(`SELECT ${COLUMNS} WHERE id=?`).get(id);
    if (!saved) throw new Error("样式模板保存失败。");
    return { status: "saved", style: readStyle(saved), replacedVersion };
  });
  // 覆盖保存后旧版号的预览不再对应当前配置，事务提交后再清理。
  if (result.status === "saved" && result.replacedVersion !== null)
    removeStylePreviews(file, result.style.id, result.replacedVersion);
  return result;
}

/** 复制成自定义模板：名称加「副本」，配置与来源一致，版号从 1 起算。 */
export function copyLibraryStyleTemplate(
  file: string,
  styleId: unknown,
): CopyStyleTemplateResult {
  const id = entryId(styleId);
  if (!id) return { status: "not_found" };
  return withLibrary(file, (db) => {
    syncBuiltinStyleTemplates(db);
    const source = db.prepare(`SELECT ${COLUMNS} WHERE id=?`).get(id);
    if (!source) return { status: "not_found" };
    const name =
      String(source.name).slice(0, MAX_NAME_LENGTH - COPY_SUFFIX.length) +
      COPY_SUFFIX;
    const copyId = randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO style_template (id, name, config_json, builtin, version, created_at, updated_at)
       VALUES (?,?,?,0,1,?,?)`,
    ).run(copyId, name, String(source.config_json), now, now);
    const copied = db.prepare(`SELECT ${COLUMNS} WHERE id=?`).get(copyId);
    if (!copied) throw new Error("样式模板复制失败。");
    return { status: "copied", style: readStyle(copied) };
  });
}

/** 内置模板不能删除。 */
export function deleteLibraryStyleTemplate(
  file: string,
  styleId: unknown,
): DeleteStyleTemplateResult {
  const id = entryId(styleId);
  if (!id) return { status: "not_found" };
  const result = withLibrary<DeleteStyleTemplateResult>(file, (db) => {
    syncBuiltinStyleTemplates(db);
    const row = db
      .prepare("SELECT builtin FROM style_template WHERE id=?")
      .get(id);
    if (!row) return { status: "not_found" };
    if (Number(row.builtin) === 1) return { status: "builtin" };
    db.prepare("DELETE FROM style_template WHERE id=?").run(id);
    return { status: "deleted" };
  });
  if (result.status === "deleted") removeStylePreviews(file, id);
  return result;
}

/**
 * 生成或复用模板当前版号的预览 DOCX。预览与导出共用同一套样式部件，
 * 因此能直接反映纸张、标题、正文、页眉页脚和页码的设置。
 */
export async function previewLibraryStyleTemplate(
  file: string,
  styleId: unknown,
): Promise<PreviewStyleTemplateResult> {
  const id = entryId(styleId);
  if (!id || !PREVIEW_ID.test(id)) return { status: "not_found" };
  const style = readLibraryStyleTemplate(file, id);
  if (!style) return { status: "not_found" };
  const bytes = await buildStylePreviewDocx(style.config);
  // 生成期间可能有另一窗口修改或删除模板。小型预览比较和发布在同一轮完成。
  const current = readLibraryStyleTemplate(file, id);
  if (!current) return { status: "not_found" };
  if (current.version !== style.version)
    return previewLibraryStyleTemplate(file, id);

  const folder = join(dirname(file), PREVIEW_FOLDER);
  mkdirSync(folder, { recursive: true });
  if (!lstatSync(folder).isDirectory()) throw new Error("样式预览目录无效。");
  const path = join(folder, `${id}-v${style.version}.docx`);
  const existing = lstatSync(path, { throwIfNoEntry: false });
  if (existing && !existing.isFile()) throw new Error("样式预览文件无效。");
  if (existing?.size === bytes.length && readFileSync(path).equals(bytes))
    return { status: "ready", path };

  const stage = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(stage, bytes, { flag: "wx" });
    renameSync(stage, path);
  } finally {
    rmSync(stage, { force: true });
  }
  return { status: "ready", path };
}
