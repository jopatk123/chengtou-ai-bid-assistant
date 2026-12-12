import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import {
  MAX_ASSET_BYTES,
  type DraftExportAsset,
  type TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import type { DatabaseSync } from "node:sqlite";
import { draftEmbeddableImage } from "../../draft-docx";
import { readProjectAssetFromDatabase, storedAssetFile } from "./assets";

/**
 * 按锁定的路径和内容指纹取图（架构 §11.2）：文件不在、内容已变或格式不能嵌入时
 * 返回 `null`，对应配图按占位导出。
 */
export function readExportAsset(
  folder: string,
  asset: DraftExportAsset,
): Uint8Array | null {
  const path = storedAssetFile(folder, asset.filePath);
  if (!path) return null;
  let bytes: Buffer;
  try {
    if (statSync(path).size > MAX_ASSET_BYTES) return null;
    bytes = readFileSync(path);
  } catch {
    return null;
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== asset.sha256) return null;
  return draftEmbeddableImage(bytes) ? bytes : null;
}

/**
 * 预检：把正文引用的资源分成可锁定的和按占位导出的。可锁定的资源连同当时的
 * 文件和指纹写进快照；待生成、生成失败、文件缺失、内容与记录不符或格式不能嵌入的
 * 资源不进快照。
 */
export function lockExportAssets(
  folder: string,
  db: DatabaseSync,
  assetIds: Iterable<string>,
): { assets: DraftExportAsset[]; unavailable: Set<string> } {
  const assets: DraftExportAsset[] = [];
  const unavailable = new Set<string>();
  for (const id of new Set(assetIds)) {
    const asset = readProjectAssetFromDatabase(db, id);
    const candidate =
      asset?.status === "ready" && asset.filePath && asset.sha256
        ? { id, filePath: asset.filePath, sha256: asset.sha256 }
        : null;
    if (candidate && readExportAsset(folder, candidate)) assets.push(candidate);
    else unavailable.add(id);
  }
  // 按编号排序：快照内容与正文里配图的先后无关。
  assets.sort((left, right) => (left.id < right.id ? -1 : 1));
  return { assets, unavailable };
}

/** 重导用：只按快照锁定的清单取图，不读当前的资源记录。 */
export function snapshotImageReader(
  folder: string,
  snapshot: TechnicalDraftSnapshot,
  publishing = false,
): (assetId: string) => Uint8Array | null {
  const locked = new Map(snapshot.assets?.map((asset) => [asset.id, asset]));
  return (assetId) => {
    const asset = locked.get(assetId);
    if (!asset) return null;
    const bytes = readExportAsset(folder, asset);
    if (!bytes && publishing)
      throw new Error("已锁定的图片发生变化，请重新预检后保存。");
    return bytes;
  };
}
