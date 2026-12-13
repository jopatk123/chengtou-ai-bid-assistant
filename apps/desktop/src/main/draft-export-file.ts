import { draftChecklist } from "./draft-checklist";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { link, lstat, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MAX_DRAFT_EXPORT_HISTORY } from "@chengtou/contracts";
import type {
  DraftExportFileSummary,
  DraftExportMode,
  DraftExportPageState,
  DraftExportReview,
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
import {
  mergeTechnicalAndBusinessDocx,
  readFilledDraftBuffer,
  saveFullBookFailureScene,
} from "./modules/business/full-book-merge";
import { buildBusinessFilledDraft } from "./modules/business/business-fill-docx";

/** 导出套用的样式模板来源；不传时按样式加入快照之前的内置版式。 */
type StyleOption = { libraryFile?: string; styleId?: string | null };

/** 导出请求：样式之外再指定草稿或定稿。 */
type PublishOption = StyleOption & { mode?: DraftExportMode };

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

const modePrefix: Record<DraftExportMode, string> = {
  draft: "技术标草稿",
  final: "技术标定稿",
};

function exportPrefix(workMode: string, mode: DraftExportMode): string {
  if (workMode === "full") return mode === "final" ? "合册定稿" : "合册草稿";
  if (workMode === "business")
    return mode === "final" ? "商务标定稿" : "商务标草稿";
  return modePrefix[mode];
}

function isMode(value: unknown): value is DraftExportMode {
  return value === "draft" || value === "final";
}

function fileName(
  id: string,
  mode: DraftExportMode = "draft",
  workMode = "technical",
) {
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
  )
    throw new Error("导出记录编号无效。");
  if (!isMode(mode)) throw new Error("导出件类型无效。");
  return `${exportPrefix(workMode, mode)}-${id}.docx`;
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
  mode: DraftExportMode,
  workMode = "technical",
): Promise<DraftExportFileSummary["fileStatus"]> {
  try {
    const path = join(await exportFolder(folder), fileName(id, mode, workMode));
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_DRAFT_BYTES) return "changed";
    // 列表会同时校验多份文档，只在内存中保留各自的当前分块。
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest("hex") === sha ? "verified" : "changed";
  } catch (error) {
    if (missing(error)) return "missing";
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "EACCES" || code === "EPERM" || code === "EBUSY")
      return "unreadable";
    throw error;
  }
}

type FileRow = {
  snapshot_id: string;
  mode: DraftExportMode;
  sha256: string;
  published_at: string;
  words: number | null;
  placeholders: number | null;
  review_key: string;
  toc: unknown;
  style_name: unknown;
  style_version: unknown;
};

const fileColumns = `f.snapshot_id, f.mode, f.sha256, f.published_at, f.words,
       f.placeholders, s.review_key,
       json_extract(s.snapshot_json, '$.toc') AS toc,
       json_extract(s.snapshot_json, '$.style.name') AS style_name,
       json_extract(s.snapshot_json, '$.style.version') AS style_version
  FROM draft_export_file f JOIN draft_export_snapshot s ON s.id=f.snapshot_id`;

function getFileRow(
  folder: string,
  id: string,
  mode: DraftExportMode,
): FileRow | undefined {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return db
      .prepare(`SELECT ${fileColumns} WHERE f.snapshot_id=? AND f.mode=?`)
      .get(id, mode) as FileRow | undefined;
  } finally {
    db.close();
  }
}

/** 最近的导出记录，最新保存的在前；同一快照的草稿与定稿各占一条。 */
function getFileRows(folder: string): FileRow[] {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return db
      .prepare(`SELECT ${fileColumns} ORDER BY f.sequence DESC LIMIT ?`)
      .all(MAX_DRAFT_EXPORT_HISTORY) as FileRow[];
  } finally {
    db.close();
  }
}

async function summarize(
  folder: string,
  row: FileRow,
  review: DraftExportReview,
): Promise<DraftExportFileSummary> {
  const id = String(row.snapshot_id);
  const { mode } = row;
  const workMode = readProjectWorkMode(folder);
  return {
    id,
    mode,
    fileName: fileName(id, mode, workMode),
    publishedAt: String(row.published_at),
    style:
      row.style_name === null
        ? null
        : {
            name: String(row.style_name),
            version: Number(row.style_version),
          },
    // 统计列加入前的记录没有这两个值，界面不显示统计。
    words: row.words === null ? null : Number(row.words),
    placeholders: row.placeholders === null ? null : Number(row.placeholders),
    // 目录页加入之前的快照没有页码域，旧导出件不提示更新域。
    pageStatus: row.toc === null ? "not_generated" : "pending_update",
    isCurrent: review.status === "ready" && review.reviewKey === row.review_key,
    fileStatus: await verifyFile(
      folder,
      id,
      String(row.sha256),
      mode,
      workMode,
    ),
  };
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
  const rows = getFileRows(folder);
  const history = await Promise.all(
    rows.map((row) => summarize(folder, row, review)),
  );
  return {
    review,
    checklist: draftChecklist(review),
    latest: history[0] ?? null,
    history,
  };
}

export async function publishDraftExport(
  folder: string,
  reviewKey: string,
  option: PublishOption = {},
): Promise<void> {
  const { mode = "draft" } = option;
  if (!isMode(mode)) throw new Error("导出件类型无效。");
  const style = resolveDraftExportStyle(option);
  if (style === null) throw new Error("样式模板不存在，请重新选择。");
  const { id } = freezeDraftExport(folder, reviewKey, style ?? null, mode);
  const directory = await exportFolder(folder);
  const workMode = readProjectWorkMode(folder);
  const path = join(directory, fileName(id, mode, workMode));
  let contents = await renderFrozenDraftExport(folder, id, {
    publishing: true,
    mode,
  });
  if (workMode === "full") {
    contents = await maybeMergeFullBook(folder, contents);
  }
  const sha = checksum(contents);
  const prior = getFileRow(folder, id, mode);
  if (prior && prior.sha256 !== sha)
    throw new Error("此次组装与原导出不一致，未覆盖旧文档。");
  if (contents.length > MAX_DRAFT_BYTES)
    throw new Error("文档超过当前导出大小限制。");
  const stats = await measureDraftExport(contents);
  // 正文里仍带【待填写】的件不能当定稿：预检没有列出的缺项在这里兜住。
  if (mode === "final" && stats.placeholders > 0)
    throw new Error(
      `导出件仍有 ${stats.placeholders} 处待填写，定稿不予导出。`,
    );
  const status = await verifyFile(folder, id, sha, mode, workMode);
  if (status === "unreadable")
    throw new Error("无法读取同名导出件，请检查文件权限或占用情况。");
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
  if ((await verifyFile(folder, id, sha, mode, workMode)) !== "verified")
    throw new Error("保存后的文档未通过校验，未记录为成功。");

  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const now = new Date().toISOString();
    // 同一快照的同一类型复用原文件。切换样式再导出旧快照时，最近记录必须跟随本次选择。
    db.prepare(
      `INSERT INTO draft_export_file (snapshot_id,mode,sha256,published_at,words,placeholders)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(snapshot_id,mode) DO UPDATE SET
         sequence=excluded.sequence, published_at=excluded.published_at,
         words=excluded.words, placeholders=excluded.placeholders`,
    ).run(id, mode, sha, now, stats.words, stats.placeholders);
    db.prepare("UPDATE project SET updated_at=?").run(now);
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

export async function verifiedDraftExportPath(
  folder: string,
  id: string,
  mode: DraftExportMode = "draft",
): Promise<string> {
  const workMode = readProjectWorkMode(folder);
  const name = fileName(id, mode, workMode);
  const row = getFileRow(folder, id, mode);
  if (
    !row ||
    (await verifyFile(folder, id, String(row.sha256), mode, workMode)) !==
      "verified"
  )
    throw new Error("导出文件不存在或已被修改，无法定位原导出件。");
  return join(await exportFolder(folder), name);
}

function readProjectWorkMode(folder: string): string {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return String(
      db.prepare("SELECT mode FROM project LIMIT 1").get()?.mode ?? "technical",
    );
  } finally {
    db.close();
  }
}

async function maybeMergeFullBook(
  folder: string,
  technical: Buffer,
): Promise<Buffer> {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  let version: number | undefined;
  try {
    const row = db
      .prepare(
        "SELECT version FROM template WHERE status='confirmed' ORDER BY version DESC LIMIT 1",
      )
      .get() as { version: number } | undefined;
    version = row?.version;
  } finally {
    db.close();
  }
  if (version === undefined) {
    // 尚无确认模版时仍导出技术部分，结果页由预检提示缺商务。
    return technical;
  }
  let business = await readFilledDraftBuffer(folder, version);
  if (!business) {
    // 幂等生成一次回填底稿再合并。
    buildBusinessFilledDraft(folder);
    business = await readFilledDraftBuffer(folder, version);
  }
  if (!business) {
    await saveFullBookFailureScene(folder, {
      stage: "missing_filled",
      message: "完整投标缺少商务回填底稿，未能合并合册。",
      technicalBytes: technical.length,
    });
    throw new Error("完整投标缺少商务回填底稿，请先生成带值的 Word 底稿。");
  }
  try {
    return await mergeTechnicalAndBusinessDocx(technical, business);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "合册合并失败。";
    await saveFullBookFailureScene(folder, {
      stage: "merge",
      message,
      technicalBytes: technical.length,
      businessPath: join("template", `v${version}`, "filled.docx"),
    });
    throw cause instanceof Error ? cause : new Error(message);
  }
}
