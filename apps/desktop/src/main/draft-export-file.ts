import { createHash } from "node:crypto";
import {
  link,
  lstat,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  DraftExportFileSummary,
  DraftExportPageState,
  DraftExportStyle,
} from "@chengtou/contracts";
import { MAX_DRAFT_BYTES } from "./draft-docx";
import {
  freezeDraftExport,
  previewDraftExport,
  renderFrozenDraftExport,
} from "./draft-export";
import { measureDraftExport } from "./draft-export-stats";
import { readLibraryStyleTemplate } from "./modules/library/style-templates";

/** 导出套用的样式模板来源；不传时按样式加入快照之前的内置版式。 */
type StyleOption = { libraryFile?: string; styleId?: string | null };

/**
 * 解析导出请求指定的样式模板：`undefined` 表示未指定，沿用内置版式；
 * `null` 表示指定的模板已不存在。
 */
export function resolveDraftExportStyle({
  libraryFile,
  styleId,
}: StyleOption): DraftExportStyle | null | undefined {
  if (styleId === null || styleId === undefined) return undefined;
  const template = libraryFile
    ? readLibraryStyleTemplate(libraryFile, styleId)
    : null;
  return template
    ? {
        templateId: template.id,
        name: template.name,
        version: template.version,
        config: template.config,
      }
    : null;
}

const checksum = (contents: Buffer) =>
  createHash("sha256").update(contents).digest("hex");
const missing = (error: unknown) =>
  (error as NodeJS.ErrnoException)?.code === "ENOENT";

function fileName(id: string) {
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
  )
    throw new Error("导出记录编号无效。");
  return `技术标草稿-${id}.docx`;
}

async function exportFolder(folder: string) {
  const directory = join(folder, "exports");
  if (!(await lstat(directory)).isDirectory())
    throw new Error("项目的 exports 不是常规文件夹。");
  return directory;
}

async function verifyFile(
  folder: string,
  id: string,
  sha: string,
): Promise<DraftExportFileSummary["fileStatus"]> {
  try {
    const path = join(await exportFolder(folder), fileName(id));
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_DRAFT_BYTES) return "changed";
    return checksum(await readFile(path)) === sha ? "verified" : "changed";
  } catch (error) {
    if (missing(error)) return "missing";
    throw error;
  }
}

function getFileRow(folder: string, id?: string) {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  const columns = `SELECT f.snapshot_id, f.sha256, f.published_at, f.words, f.placeholders, s.review_key,
            json_extract(s.snapshot_json, '$.toc') AS toc,
            json_extract(s.snapshot_json, '$.style.name') AS style_name,
            json_extract(s.snapshot_json, '$.style.version') AS style_version
       FROM draft_export_file f JOIN draft_export_snapshot s ON s.id=f.snapshot_id`;
  try {
    return id === undefined
      ? db.prepare(columns + " ORDER BY f.sequence DESC LIMIT 1").get()
      : db.prepare(columns + " WHERE f.snapshot_id=?").get(id);
  } finally {
    db.close();
  }
}

export async function readDraftExportPage(
  folder: string,
  option: StyleOption = {},
): Promise<DraftExportPageState> {
  const style = resolveDraftExportStyle(option);
  const review =
    style === null
      ? { status: "style_required" as const }
      : previewDraftExport(folder, style ?? null);
  const last = getFileRow(folder);
  if (!last) return { review, latest: null };
  const id = String(last.snapshot_id);
  return {
    review,
    latest: {
      id,
      fileName: fileName(id),
      publishedAt: String(last.published_at),
      style:
        last.style_name === null
          ? null
          : {
              name: String(last.style_name),
              version: Number(last.style_version),
            },
      // 统计列加入前的记录没有这两个值，界面不显示统计。
      words: last.words === null ? null : Number(last.words),
      placeholders:
        last.placeholders === null ? null : Number(last.placeholders),
      // 目录页加入之前的快照没有页码域，旧导出件不提示更新域。
      pageStatus: last.toc === null ? "not_generated" : "pending_update",
      isCurrent:
        review.status === "ready" && review.reviewKey === last.review_key,
      fileStatus: await verifyFile(folder, id, String(last.sha256)),
    },
  };
}

export async function publishDraftExport(
  folder: string,
  reviewKey: string,
  option: StyleOption = {},
): Promise<void> {
  const style = resolveDraftExportStyle(option);
  if (style === null) throw new Error("样式模板不存在，请重新选择。");
  const { id } = freezeDraftExport(folder, reviewKey, style ?? null);
  const directory = await exportFolder(folder);
  const path = join(directory, fileName(id));
  const contents = await renderFrozenDraftExport(folder, id, {
    publishing: true,
  });
  const sha = checksum(contents);
  const prior = getFileRow(folder, id);
  if (prior && prior.sha256 !== sha)
    throw new Error("此次组装与原导出不一致，未覆盖旧文档。");
  if (contents.length > MAX_DRAFT_BYTES)
    throw new Error("草稿超过当前导出大小限制。");
  const stats = await measureDraftExport(contents);
  const status = await verifyFile(folder, id, sha);
  if (status === "changed") throw new Error("同名导出件已被修改，未覆盖。");
  if (status === "missing") {
    const tempFolder = await mkdtemp(join(directory, ".draft-"));
    const stage = join(tempFolder, "document.docx");
    try {
      await writeFile(stage, contents, { flag: "wx", mode: 0o600 });
      try {
        // Publish the complete file without replacing an existing pathname.
        await link(stage, path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== "EEXIST") throw error;
      }
    } finally {
      await rm(tempFolder, { recursive: true, force: true });
    }
  }
  if ((await verifyFile(folder, id, sha)) !== "verified")
    throw new Error("保存后的文档未通过校验，未记录为成功。");

  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const now = new Date().toISOString();
    // 同一快照复用原文件。切换样式再导出旧快照时，最近记录必须跟随本次选择。
    db.prepare(
      `INSERT INTO draft_export_file (snapshot_id,sha256,published_at,words,placeholders)
       VALUES (?,?,?,?,?)
       ON CONFLICT(snapshot_id) DO UPDATE SET
         sequence=excluded.sequence, published_at=excluded.published_at,
         words=excluded.words, placeholders=excluded.placeholders`,
    ).run(id, sha, now, stats.words, stats.placeholders);
    db.prepare("UPDATE project SET updated_at=?").run(now);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

export async function verifiedDraftExportPath(
  folder: string,
  id: string,
): Promise<string> {
  const name = fileName(id);
  const row = getFileRow(folder, id);
  if (!row || (await verifyFile(folder, id, String(row.sha256))) !== "verified")
    throw new Error("导出文件不存在或已被修改，无法定位原导出件。");
  return join(await exportFolder(folder), name);
}
