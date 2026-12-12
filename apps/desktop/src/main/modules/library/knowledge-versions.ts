import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { KnowledgeVersionLookup } from "../dependencies/dependency";
import { hasTable } from "../../infra/db/table-columns";

/**
 * 一次依赖核对用一份只读资料库连接：查询结果按文档缓存，用完即关。
 * 文档不在库中或索引未完成时返回 `null`，表示上游已不可用。
 */
export function withKnowledgeVersions<T>(
  libraryFile: string | null,
  use: (lookup: KnowledgeVersionLookup) => T,
): T {
  if (!libraryFile || !existsSync(libraryFile)) return use(() => null);
  const db = new DatabaseSync(libraryFile, { readOnly: true });
  try {
    if (!hasTable(db, "knowledge_document")) return use(() => null);
    const cache = new Map<string, number | null>();
    const lookup: KnowledgeVersionLookup = (documentId) => {
      if (!cache.has(documentId)) {
        const row = db
          .prepare("SELECT version,status FROM knowledge_document WHERE id=?")
          .get(documentId) as
          { version?: unknown; status?: unknown } | undefined;
        cache.set(
          documentId,
          row && row.status === "ready" ? Number(row.version) : null,
        );
      }
      return cache.get(documentId) ?? null;
    };
    return use(lookup);
  } finally {
    db.close();
  }
}
