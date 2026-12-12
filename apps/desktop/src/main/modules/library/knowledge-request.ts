import { isRecord, stringList } from "./field-rules";

export type NormalizedKnowledgeImport = {
  category: string;
  tags: string[];
};

/** 分类与标签由界面填写；文件路径只接受主进程选择框给出的值。 */
export function normalizeKnowledgeImport(
  request: unknown,
): NormalizedKnowledgeImport | null {
  const body = isRecord(request) ? request : {};
  const rawCategory = body.category;
  if (typeof rawCategory !== "string" || !rawCategory.trim()) return null;
  const category = rawCategory.trim();
  if (category.length > 100) return null;
  const tags = stringList(body.tags ?? []);
  if (!tags.ok) return null;
  return { category, tags: tags.items };
}

export function normalizeKnowledgeSearch(request: unknown): {
  query: string;
  category: string | null;
  limit: number;
} | null {
  if (!isRecord(request) || typeof request.query !== "string") return null;
  const query = request.query.trim();
  if (!query || query.length > 100) return null;
  const category =
    typeof request.category === "string" && request.category.trim()
      ? request.category.trim()
      : null;
  if (category && category.length > 100) return null;
  const limit =
    typeof request.limit === "number" && Number.isInteger(request.limit)
      ? Math.max(1, Math.min(50, request.limit))
      : 30;
  return { query, category, limit };
}
