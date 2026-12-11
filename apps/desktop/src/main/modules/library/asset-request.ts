import {
  LIBRARY_ASSET_KINDS,
  type LibraryAssetKind,
} from "@chengtou/contracts";

const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 30;

export type NormalizedAddAssetsRequest = {
  kind: LibraryAssetKind;
  tags: string[];
  paths: string[];
};

export type NormalizeAddAssetsResult =
  | { status: "ready"; request: NormalizedAddAssetsRequest }
  | { status: "invalid"; reason: "malformed" | "kind_invalid" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAssetKind(value: unknown): value is LibraryAssetKind {
  return (
    typeof value === "string" &&
    (LIBRARY_ASSET_KINDS as readonly string[]).includes(value)
  );
}

/** 标签去重、去空白、去空项，保持原顺序。 */
function normalizeTags(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_TAGS) return null;
  const tags: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const tag = item.trim();
    if (!tag) continue;
    if (tag.length > MAX_TAG_LENGTH) return null;
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

function normalizePaths(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const paths: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item.trim()) return null;
    paths.push(item);
  }
  return paths;
}

/** 校验并规整图片导入请求；分类、标签来自界面，文件路径来自主进程选择框。 */
export function normalizeAddAssetsRequest(
  request: unknown,
): NormalizeAddAssetsResult {
  if (!isRecord(request)) return { status: "invalid", reason: "malformed" };
  if (!isAssetKind(request.kind))
    return { status: "invalid", reason: "kind_invalid" };
  const tags = normalizeTags(request.tags);
  const paths = normalizePaths(request.paths);
  if (!tags || !paths) return { status: "invalid", reason: "malformed" };
  return { status: "ready", request: { kind: request.kind, tags, paths } };
}

/** 资信条目 ID：只接受非空字符串，其余按未找到处理。 */
export function normalizeAssetId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return id || null;
}
