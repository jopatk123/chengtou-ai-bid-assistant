import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type {
  AddLibraryAssetsResult,
  DeleteLibraryAssetResult,
  LibraryAsset,
  LibraryAssetKind,
} from "@chengtou/contracts";
import { normalizeAddAssetsRequest, normalizeAssetId } from "./asset-request";
import { withLibrary } from "./library-db";

const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".pdf"]);
const MAX_ASSET_BYTES = 20 * 1024 * 1024;
/** 库内只保存本模块写入的相对路径，删除和打开前再核对一次。 */
const STORED_PATH = /^assets\/[a-f0-9-]+\.(jpg|jpeg|png|webp|pdf)$/;
const ASSET_COLUMNS =
  "id, name, kind, tags_json, size_bytes, created_at FROM credential_asset";

function parseStringArray(value: unknown): string[] {
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

/** 资信条目对图片的引用数：证书图片、业绩证明和员工照片。 */
export function assetReferenceCounts(db: DatabaseSync): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (id: string | null) => {
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  };
  for (const row of db
    .prepare("SELECT image_asset_ids_json FROM credential_certificate")
    .all())
    for (const id of parseStringArray(row.image_asset_ids_json)) add(id);
  for (const row of db
    .prepare("SELECT proof_asset_ids_json FROM credential_performance")
    .all())
    for (const id of parseStringArray(row.proof_asset_ids_json)) add(id);
  for (const row of db
    .prepare("SELECT photo_asset_id FROM credential_employee")
    .all())
    add(
      row.photo_asset_id === null || row.photo_asset_id === undefined
        ? null
        : String(row.photo_asset_id),
    );
  return counts;
}

function readAsset(row: Record<string, unknown>, references: number) {
  return {
    id: String(row.id),
    name: String(row.name),
    kind: String(row.kind) as LibraryAssetKind,
    tags: parseStringArray(row.tags_json),
    sizeBytes: Number(row.size_bytes),
    references,
    createdAt: String(row.created_at),
  } satisfies LibraryAsset;
}

export function listLibraryAssets(file: string): LibraryAsset[] {
  return withLibrary(file, (db) => {
    const counts = assetReferenceCounts(db);
    return db
      .prepare(`SELECT ${ASSET_COLUMNS} ORDER BY created_at DESC, id`)
      .all()
      .map((row) => readAsset(row, counts.get(String(row.id)) ?? 0));
  });
}

type Plan = {
  path: string;
  extension: string;
  size: number;
  sha256: string;
};

function planImports(paths: string[]): Plan[] | AddLibraryAssetsResult {
  const plans: Plan[] = [];
  // 先整体校验，任何一个文件不合规都不导入。
  for (const path of paths) {
    const extension = extname(path).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(extension))
      return { status: "invalid", reason: "unsupported_file" };
    const size = statSync(path).size;
    if (size > MAX_ASSET_BYTES)
      return { status: "invalid", reason: "too_large" };
    plans.push({
      path,
      extension,
      size,
      sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
    });
  }
  return plans;
}

/** 复制所选文件到资料库；内容哈希相同的文件只保留一份并计入重复数。 */
export function addLibraryAssets(
  file: string,
  request: unknown,
): AddLibraryAssetsResult {
  const normalized = normalizeAddAssetsRequest(request);
  if (normalized.status === "invalid") return normalized;
  const { kind, tags, paths } = normalized.request;
  const planned = planImports(paths);
  if (!Array.isArray(planned)) return planned;

  return withLibrary(file, (db) => {
    const folder = dirname(file);
    mkdirSync(join(folder, "assets"), { recursive: true });
    const counts = assetReferenceCounts(db);
    const assets: LibraryAsset[] = [];
    const copied: string[] = [];
    const now = new Date().toISOString();
    let duplicates = 0;
    try {
      for (const plan of planned) {
        const existing = db
          .prepare(`SELECT ${ASSET_COLUMNS} WHERE sha256=?`)
          .get(plan.sha256);
        if (existing) {
          duplicates += 1;
          assets.push(
            readAsset(existing, counts.get(String(existing.id)) ?? 0),
          );
          continue;
        }
        const id = randomUUID();
        const relative = `assets/${id}${plan.extension}`;
        copyFileSync(plan.path, join(folder, relative));
        copied.push(join(folder, relative));
        const name = basename(plan.path);
        db.prepare(
          `INSERT INTO credential_asset (id, kind, name, file_path, sha256, size_bytes, tags_json, created_at)
           VALUES (?,?,?,?,?,?,?,?)`,
        ).run(
          id,
          kind,
          name,
          relative,
          plan.sha256,
          plan.size,
          JSON.stringify(tags),
          now,
        );
        assets.push({
          id,
          name,
          kind,
          tags,
          sizeBytes: plan.size,
          references: 0,
          createdAt: now,
        });
      }
    } catch (error) {
      for (const path of copied) rmSync(path, { force: true });
      throw error;
    }
    return { status: "imported", assets, duplicates };
  });
}

/** 被资信条目引用的图片不能直接删除（FR-LIB-05）。 */
export function deleteLibraryAsset(
  file: string,
  assetId: unknown,
): DeleteLibraryAssetResult {
  const id = normalizeAssetId(assetId);
  if (!id) return { status: "not_found" };
  return withLibrary(file, (db) => {
    const row = db
      .prepare("SELECT file_path FROM credential_asset WHERE id=?")
      .get(id);
    if (!row) return { status: "not_found" };
    const references = assetReferenceCounts(db).get(id) ?? 0;
    if (references > 0) return { status: "referenced", references };
    db.prepare("DELETE FROM credential_asset WHERE id=?").run(id);
    const relative = String(row.file_path);
    if (STORED_PATH.test(relative)) rmSync(join(dirname(file), relative));
    return { status: "deleted" };
  });
}

/** 打开图片用的本机路径；条目不存在或路径异常时返回 `null`。 */
export function libraryAssetPath(
  file: string,
  assetId: unknown,
): string | null {
  const id = normalizeAssetId(assetId);
  if (!id) return null;
  return withLibrary(file, (db) => {
    const row = db
      .prepare("SELECT file_path FROM credential_asset WHERE id=?")
      .get(id);
    if (!row) return null;
    const relative = String(row.file_path);
    return STORED_PATH.test(relative) ? join(dirname(file), relative) : null;
  });
}
