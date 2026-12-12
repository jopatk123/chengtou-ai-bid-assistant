import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  isAssetId,
  type GenerateAssetResult,
  type ProjectAsset,
} from "@chengtou/contracts";
import { withProject } from "../../infra/db/project-transaction";
import {
  AssetWriteError,
  failAsset,
  readProjectAssetFromDatabase,
  storeAssetBytes,
} from "./assets";

/** 把一份 Mermaid 源码渲染成图片字节；由主进程注入，测试里用合成图片代替。 */
export type MermaidRenderer = (source: string) => Promise<Uint8Array>;

const MERMAID_MODE = "mermaid-local";
const MAX_REASON_LENGTH = 300;
/** 渲染失败重试一次；仍失败才记下原因（架构 §11.4）。 */
const ATTEMPTS = 2;

/** 失败原因只留一句可读文字：不带堆栈和本机路径，过长时截断。 */
function reasonOf(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error))
    .replace(/\s+/g, " ")
    .trim();
  return (text || "配图渲染失败。").slice(0, MAX_REASON_LENGTH);
}

function readAsset(folder: string, assetId: string): ProjectAsset | null {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readProjectAssetFromDatabase(db, assetId);
  } finally {
    db.close();
  }
}

/**
 * 生成失败不破坏已有内容：已有图片的资源保留原图，其余记下原因并清掉文件。
 * 资源已不存在时返回 `null`。调用方负责提交事务。
 */
export function failAssetGeneration(
  db: DatabaseSync,
  folder: string,
  assetId: string,
  reason: string,
): ProjectAsset | null {
  const current = readProjectAssetFromDatabase(db, assetId);
  if (!current) return null;
  return current.status === "ready"
    ? current
    : failAsset(db, folder, assetId, reason);
}

/** 按资源记录里的提示词生成图片内容（FR-WRT-13、FR-WRT-14）。 */
export class AssetGenerationRunner {
  private readonly active = new Set<string>();

  constructor(private readonly renderMermaid: MermaidRenderer) {}

  async generate(
    folder: string,
    assetId: unknown,
  ): Promise<GenerateAssetResult> {
    if (!isAssetId(assetId)) return { status: "not_found" };
    const key = `${folder}\u0000${assetId}`;
    if (this.active.has(key)) return { status: "busy" };
    this.active.add(key);
    try {
      return await this.run(folder, assetId);
    } finally {
      this.active.delete(key);
    }
  }

  private async run(
    folder: string,
    assetId: string,
  ): Promise<GenerateAssetResult> {
    const asset = readAsset(folder, assetId);
    if (!asset) return { status: "not_found" };
    if (asset.kind !== "mermaid")
      return { status: "unsupported", kind: asset.kind };
    const source = asset.prompt?.trim() ?? "";
    let bytes: Uint8Array | null = null;
    let failure = "配图缺少提示词，无法生成。";
    for (let attempt = 0; source && attempt < ATTEMPTS && !bytes; attempt++) {
      try {
        const rendered = await this.renderMermaid(source);
        if (!rendered.byteLength) throw new Error("渲染结果为空。");
        bytes = rendered;
      } catch (error) {
        failure = reasonOf(error);
      }
    }
    return withProject<GenerateAssetResult>(folder, (db) => {
      const current = readProjectAssetFromDatabase(db, assetId);
      if (!current) return { status: "not_found" };
      if (
        current.updatedAt !== asset.updatedAt ||
        current.prompt !== asset.prompt
      )
        return { status: "input_changed" };
      if (bytes) {
        try {
          const saved = storeAssetBytes(
            db,
            folder,
            assetId,
            bytes,
            MERMAID_MODE,
          );
          db.prepare("UPDATE project SET updated_at=?").run(saved.updatedAt);
          return { status: "generated", asset: saved };
        } catch (error) {
          if (!(error instanceof AssetWriteError)) throw error;
          failure = error.message;
        }
      }
      const failed = failAssetGeneration(db, folder, assetId, failure);
      return failed
        ? { status: "failed", asset: failed, reason: failure }
        : { status: "not_found" };
    });
  }
}
