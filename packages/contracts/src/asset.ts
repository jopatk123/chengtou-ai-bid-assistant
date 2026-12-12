/**
 * 项目内图片资源（FR-WRT-17）。资源本体是项目文件夹里的文件，
 * 本表只记它的来源、状态和内容指纹；正文通过资源 ID 引用它。
 */
export const ASSET_KINDS = [
  "ai_image",
  "mermaid",
  "html_image",
  "original",
  "library",
  "attachment",
] as const;

export type AssetKind = (typeof ASSET_KINDS)[number];

const ASSET_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

/** 资源编号是否为本模块签发的 UUID；不是的编号一律按不存在处理。 */
export function isAssetId(value: unknown): value is string {
  return typeof value === "string" && ASSET_ID.test(value);
}

/** 按文件头识别的图片格式；识别不出时为 `null`，原字节仍保留。 */
export const IMAGE_FORMATS = ["png", "jpeg", "gif", "bmp", "webp"] as const;

/** 单个资源文件的大小上限；图像模型取回的原图同样受它约束。 */
export const MAX_ASSET_BYTES = 20 * 1024 * 1024;

export type ImageFormat = (typeof IMAGE_FORMATS)[number];

/** 待生成、已有文件、生成失败。 */
export type AssetStatus = "pending" | "ready" | "failed";

export interface ProjectAsset {
  id: string;
  /** 所属小节；与具体小节无关的资源为空。 */
  nodeId: string | null;
  kind: AssetKind;
  status: AssetStatus;
  /** 相对项目文件夹的路径；待生成或失败时为空。 */
  filePath: string | null;
  format: ImageFormat | null;
  width: number | null;
  height: number | null;
  sizeBytes: number;
  /** 文件内容的 SHA-256；尚无文件时为空。 */
  sha256: string | null;
  /** 生成提示词。 */
  prompt: string | null;
  /** 模型或渲染方式。 */
  generationMode: string | null;
  /** 原方案、知识条目等来源。 */
  sourceRef: string | null;
  /** 失败原因；仅失败时非空。 */
  failure: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssetListFilter {
  nodeId?: string;
  kind?: AssetKind;
}

/** 文件由主进程弹出选择框给出；取消选择时不改动资源。 */
export type ReplaceAssetResult =
  | { status: "cancelled" }
  | { status: "replaced"; asset: ProjectAsset }
  | { status: "not_found" }
  | {
      status: "invalid";
      reason: "malformed" | "unsupported_file" | "too_large";
    };

export type DeleteAssetResult =
  | { status: "deleted" }
  /** 仍被当前正文引用；`references` 是引用它的配图数。 */
  | { status: "referenced"; references: number }
  | { status: "not_found" };

/**
 * 按资源记录的提示词生成图片内容。失败不破坏已有内容：
 * 待生成或已失败的资源记下原因，已有图片的资源保留原来的图片。
 */
export type GenerateAssetResult =
  | { status: "generated"; asset: ProjectAsset }
  | { status: "failed"; asset: ProjectAsset; reason: string }
  /** 这种资源类型没有可用的生成方式。 */
  | { status: "unsupported"; kind: AssetKind }
  /** 同一资源正在生成中。 */
  | { status: "busy" }
  | { status: "input_changed" }
  | { status: "not_found" };
