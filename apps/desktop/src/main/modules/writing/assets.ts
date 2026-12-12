import { createHash, randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  ASSET_KINDS,
  isAssetId,
  MAX_ASSET_BYTES,
  type AssetKind,
  type AssetListFilter,
  type AssetStatus,
  type DeleteAssetResult,
  type ImageFormat,
  type ProjectAsset,
  type ReplaceAssetResult,
} from "@chengtou/contracts";
import {
  withProject,
  afterProjectCommit,
} from "../../infra/db/project-transaction";
import { readImageInfo } from "../../infra/files/image-info";
import { deleteImageRunsForAsset } from "./asset-image-runs";
import { countAssetReferences } from "./asset-references";
import { snapshotLocksAssetFile } from "./asset-snapshot-lock";

const KIND_FOLDERS: Record<AssetKind, string> = {
  ai_image: "ai",
  mermaid: "mermaid",
  html_image: "html",
  original: "original",
  library: "library",
  attachment: "attachment",
};
const EXTENSIONS: Record<ImageFormat, string> = {
  png: "png",
  jpeg: "jpg",
  gif: "gif",
  bmp: "bmp",
  webp: "webp",
};
/** 库内只保存本模块写入的相对路径，删除和打开前再核对一次。 */
const STORED_PATH =
  /^assets\/(?:ai|mermaid|html|original|library|attachment)\/[a-f0-9-]{36}-[a-f0-9]{16}\.(?:png|jpg|gif|bmp|webp|bin)$/;
const COLUMNS =
  "id,node_id,kind,status,file_path,format,width,height,size_bytes,sha256,prompt,generation_mode,source_ref,failure,created_at,updated_at";

export type NewAssetInput = {
  nodeId?: string | null;
  kind: AssetKind;
  prompt?: string | null;
  generationMode?: string | null;
  sourceRef?: string | null;
};

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function number(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

function readAsset(row: Record<string, unknown>): ProjectAsset {
  return {
    id: String(row.id),
    nodeId: text(row.node_id),
    kind: String(row.kind) as AssetKind,
    status: String(row.status) as AssetStatus,
    filePath: text(row.file_path),
    format: text(row.format) as ImageFormat | null,
    width: number(row.width),
    height: number(row.height),
    sizeBytes: Number(row.size_bytes),
    sha256: text(row.sha256),
    prompt: text(row.prompt),
    generationMode: text(row.generation_mode),
    sourceRef: text(row.source_ref),
    failure: text(row.failure),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/** 读一条资源；编号不是本模块签发的 UUID 时按不存在处理。 */
export function readProjectAssetFromDatabase(
  db: DatabaseSync,
  assetId: unknown,
): ProjectAsset | null {
  if (!isAssetId(assetId)) return null;
  const row = db
    .prepare(`SELECT ${COLUMNS} FROM asset WHERE id=?`)
    .get(assetId);
  return row ? readAsset(row) : null;
}

export function listProjectAssetsFromDatabase(
  db: DatabaseSync,
  filter: AssetListFilter = {},
): ProjectAsset[] {
  return db
    .prepare(
      // 按登记先后列出：同一毫秒内登记的多条资源靠自增 rowid 区分，不靠随机编号。
      `SELECT ${COLUMNS} FROM asset
       WHERE (? IS NULL OR node_id=?) AND (? IS NULL OR kind=?)
       ORDER BY rowid`,
    )
    .all(
      filter.nodeId ?? null,
      filter.nodeId ?? null,
      filter.kind ?? null,
      filter.kind ?? null,
    )
    .map(readAsset);
}

/** 库内相对路径对应的本机文件；路径不是本模块写入的形式时返回 `null`。 */
export function storedAssetFile(
  folder: string,
  relative: string,
): string | null {
  if (!STORED_PATH.test(relative)) return null;
  const path = join(folder, relative);
  try {
    // 项目可以从其他文件夹打开，不能仅凭相对路径的文字判断文件留在项目内。
    return lstatSync(join(folder, "assets")).isDirectory() &&
      lstatSync(dirname(path)).isDirectory() &&
      lstatSync(path).isFile()
      ? path
      : null;
  } catch {
    return null;
  }
}

/**
 * 资源记录不再指向这个文件时移除它；被导出快照锁定的旧文件保留，
 * 快照才能按当时的图片重导。
 */
function releaseAssetFile(db: DatabaseSync, folder: string, relative: string) {
  afterProjectCommit(db, () => {
    const path = storedAssetFile(folder, relative);
    if (!path) return;
    // 重新持有写锁，防止同一资源在提交间隙又换回旧文件。
    db.exec("BEGIN IMMEDIATE");
    try {
      if (
        !db.prepare("SELECT 1 FROM asset WHERE file_path=?").get(relative) &&
        !snapshotLocksAssetFile(db, relative)
      )
        rmSync(path, { force: true });
    } finally {
      db.exec("COMMIT");
    }
  });
}

export class AssetWriteError extends Error {}

/**
 * 写入资源文件并返回相对路径。文件名带内容指纹：同一资源换内容就换文件，
 * 旧文件不会被后来的内容覆盖。
 */
function writeAssetFile(
  folder: string,
  kind: AssetKind,
  id: string,
  sha256: string,
  extension: string,
  bytes: Uint8Array,
): string {
  const relative = `assets/${KIND_FOLDERS[kind]}/${id}-${sha256.slice(0, 16)}.${extension}`;
  const target = join(folder, relative);
  const staging = `${target}.${randomUUID()}.tmp`;
  try {
    for (const directory of [join(folder, "assets"), dirname(target)]) {
      const entry = lstatSync(directory, { throwIfNoEntry: false });
      if (!entry) mkdirSync(directory);
      else if (!entry.isDirectory()) throw new Error("图片目录无效。");
    }
    try {
      writeFileSync(staging, bytes, { flag: "wx", mode: 0o600 });
      renameSync(staging, target);
    } catch (error) {
      rmSync(staging, { force: true });
      throw error;
    }
  } catch (error) {
    throw new AssetWriteError("无法保存图片，请检查项目目录和磁盘空间。", {
      cause: error,
    });
  }
  return relative;
}

/** 即使同一毫秒连续修改，生成任务也能区分资源版本。 */
function nextUpdate(current: ProjectAsset) {
  return new Date(
    Math.max(Date.now(), Date.parse(current.updatedAt) + 1),
  ).toISOString();
}

function mustRead(db: DatabaseSync, assetId: string): ProjectAsset {
  const asset = readProjectAssetFromDatabase(db, assetId);
  if (!asset) throw new Error("资源不存在。");
  return asset;
}

/** 登记一个待生成的资源；文件要等生成或替换后才落盘。调用方负责提交事务。 */
export function createPendingAsset(
  db: DatabaseSync,
  input: NewAssetInput,
): ProjectAsset {
  if (!(ASSET_KINDS as readonly string[]).includes(input.kind))
    throw new Error("资源类型无效。");
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO asset (id,node_id,kind,status,prompt,generation_mode,source_ref,created_at,updated_at)
     VALUES (?,?,?,'pending',?,?,?,?,?)`,
  ).run(
    id,
    input.nodeId ?? null,
    input.kind,
    input.prompt ?? null,
    input.generationMode ?? null,
    input.sourceRef ?? null,
    now,
    now,
  );
  return mustRead(db, id);
}

/** 落盘后的资源：按表约束，此时状态为就绪，必有文件和内容指纹。 */
export type StoredAsset = ProjectAsset & {
  status: "ready";
  filePath: string;
  sha256: string;
};

/**
 * 落盘资源内容并记下格式、尺寸和内容指纹；格式按文件头识别，识别不出时保留原字节。
 * `generationMode` 记下这版内容的来源（本地渲染、图像模型），省略时沿用原值。
 * 调用方负责提交事务：事务回滚只会留下未被引用的文件，不会留下指向空文件的记录。
 */
export function storeAssetBytes(
  db: DatabaseSync,
  folder: string,
  assetId: string,
  bytes: Uint8Array,
  generationMode?: string,
): StoredAsset {
  const current = mustRead(db, assetId);
  if (bytes.length > MAX_ASSET_BYTES)
    throw new AssetWriteError("图片超过 20 MB，无法作为项目资源。");
  const info = readImageInfo(bytes);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const relative = writeAssetFile(
    folder,
    current.kind,
    current.id,
    sha256,
    info ? EXTENSIONS[info.format] : "bin",
    bytes,
  );
  db.prepare(
    `UPDATE asset SET status='ready', file_path=?, format=?, width=?, height=?,
     size_bytes=?, sha256=?, generation_mode=COALESCE(?, generation_mode),
     failure=NULL, updated_at=? WHERE id=?`,
  ).run(
    relative,
    info?.format ?? null,
    info?.width ?? null,
    info?.height ?? null,
    bytes.length,
    sha256,
    generationMode ?? null,
    nextUpdate(current),
    current.id,
  );
  if (current.filePath && current.filePath !== relative)
    releaseAssetFile(db, folder, current.filePath);
  return mustRead(db, current.id) as StoredAsset;
}

/** 清掉内容记录时的列：状态与内容必须同一条语句改，表约束要求「有文件」与「已就绪」同时成立。 */
const CLEARED =
  "file_path=NULL, format=NULL, width=NULL, height=NULL, size_bytes=0, sha256=NULL, generation_mode=NULL";

/** 记下生成失败的原因；失败的资源不带文件，正文按缺图处理。调用方负责提交事务。 */
export function failAsset(
  db: DatabaseSync,
  folder: string,
  assetId: string,
  reason: string,
): ProjectAsset {
  const current = mustRead(db, assetId);
  db.prepare(
    `UPDATE asset SET status='failed', ${CLEARED}, failure=?, updated_at=? WHERE id=?`,
  ).run(reason, nextUpdate(current), current.id);
  if (current.filePath) releaseAssetFile(db, folder, current.filePath);
  return mustRead(db, current.id);
}

/**
 * 配图提示词变了：资源记下新提示词并回到待生成，旧图片不再对应当前图意。
 * 资源编号不变，正文不必改写。调用方负责提交事务。
 */
export function restateAssetPrompt(
  db: DatabaseSync,
  folder: string,
  assetId: string,
  prompt: string,
): ProjectAsset {
  const current = mustRead(db, assetId);
  db.prepare(
    `UPDATE asset SET status='pending', ${CLEARED}, prompt=?, failure=NULL, updated_at=? WHERE id=?`,
  ).run(prompt, nextUpdate(current), current.id);
  if (current.filePath) releaseAssetFile(db, folder, current.filePath);
  return mustRead(db, current.id);
}

function normalizeListFilter(value: unknown): AssetListFilter {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value))
    throw new Error("资源筛选条件无效。");
  const { nodeId, kind } = value as Record<string, unknown>;
  const filter: AssetListFilter = {};
  if (nodeId !== undefined && nodeId !== null) {
    if (typeof nodeId !== "string" || !nodeId || nodeId.length > 512)
      throw new Error("资源筛选条件无效。");
    filter.nodeId = nodeId;
  }
  if (kind !== undefined && kind !== null) {
    if (
      typeof kind !== "string" ||
      !(ASSET_KINDS as readonly string[]).includes(kind)
    )
      throw new Error("资源筛选条件无效。");
    filter.kind = kind as AssetKind;
  }
  return filter;
}

export function listProjectAssets(
  folder: string,
  filter?: unknown,
): ProjectAsset[] {
  const normalized = normalizeListFilter(filter);
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return listProjectAssetsFromDatabase(db, normalized);
  } finally {
    db.close();
  }
}

/** 用用户选定的本地文件替换资源内容；资源编号和正文引用保持不变。 */
export function replaceProjectAsset(
  folder: string,
  assetId: unknown,
  path: unknown,
): ReplaceAssetResult {
  if (typeof path !== "string" || !path)
    return { status: "invalid", reason: "malformed" };
  let bytes: Buffer;
  try {
    if (statSync(path).size > MAX_ASSET_BYTES)
      return { status: "invalid", reason: "too_large" };
    bytes = readFileSync(path);
  } catch {
    return { status: "invalid", reason: "malformed" };
  }
  if (!readImageInfo(bytes))
    return { status: "invalid", reason: "unsupported_file" };

  return withProject<ReplaceAssetResult>(folder, (db) => {
    const current = readProjectAssetFromDatabase(db, assetId);
    if (!current) return { status: "not_found" };
    const asset = storeAssetBytes(db, folder, current.id, bytes, "local-file");
    db.prepare("UPDATE project SET updated_at=?").run(asset.updatedAt);
    return { status: "replaced", asset };
  });
}

export function deleteProjectAsset(
  folder: string,
  assetId: unknown,
): DeleteAssetResult {
  return withProject<DeleteAssetResult>(folder, (db) => {
    const current = readProjectAssetFromDatabase(db, assetId);
    if (!current) return { status: "not_found" };
    const references = countAssetReferences(db, current.id);
    if (references > 0) return { status: "referenced", references };
    deleteImageRunsForAsset(db, current.id);
    db.prepare("DELETE FROM asset WHERE id=?").run(current.id);
    db.prepare("UPDATE project SET updated_at=?").run(new Date().toISOString());
    if (current.filePath) releaseAssetFile(db, folder, current.filePath);
    return { status: "deleted" };
  });
}

/** 打开图片用的本机路径；资源没有文件或文件已不在时返回 `null`。 */
export function projectAssetPath(
  folder: string,
  assetId: unknown,
): string | null {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const asset = readProjectAssetFromDatabase(db, assetId);
    if (!asset?.filePath) return null;
    return storedAssetFile(folder, asset.filePath);
  } finally {
    db.close();
  }
}
