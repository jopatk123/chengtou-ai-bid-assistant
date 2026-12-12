import type { KnowledgeSkipReason } from "@chengtou/contracts";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { hasTable } from "../../infra/db/table-columns";

/** 送进写作材料的知识分块；只带标题、小标题、正文和原件位置，不带文件路径。 */
export type KnowledgePassage = {
  documentId: string;
  documentVersion: number;
  documentTitle: string;
  heading: string | null;
  text: string;
  location: string;
};

export type SectionKnowledgeMaterial = {
  passages: KnowledgePassage[];
  skipped: { documentId: string; reason: KnowledgeSkipReason }[];
};

/** 单节材料里的知识预算：按块累加，超出后不再纳入。 */
export const maxKnowledgeCharacters = 8000;
/** 每篇文档最多取几块：一篇长文不挤占全部预算。 */
const maxPassagesPerDocument = 2;
const minQueryLength = 3;
const maxQueries = 6;

type Row = Record<string, unknown>;

/** 用本节标题和评分项名称检索分块；命中不足时按文档顺序补齐。 */
function pickOrdinals(
  db: DatabaseSync,
  documentId: string,
  version: number,
  queries: readonly string[],
  hasIndex: boolean,
): number[] {
  const picked: number[] = [];
  const add = (value: unknown) => {
    const ordinal = Number(value);
    if (!Number.isSafeInteger(ordinal)) return;
    if (picked.includes(ordinal) || picked.length >= maxPassagesPerDocument)
      return;
    picked.push(ordinal);
  };
  if (hasIndex)
    for (const query of queries) {
      if (picked.length >= maxPassagesPerDocument) break;
      const rows = db
        .prepare(
          "SELECT f.ordinal FROM knowledge_fts f WHERE knowledge_fts MATCH ? AND f.document_id=? AND f.version=? ORDER BY bm25(knowledge_fts),f.ordinal LIMIT ?",
        )
        .all(
          `"${query.replaceAll('"', '""')}"`,
          documentId,
          version,
          maxPassagesPerDocument,
        ) as Row[];
      for (const row of rows) add(row.ordinal);
    }
  if (picked.length < maxPassagesPerDocument) {
    const rows = db
      .prepare(
        "SELECT ordinal FROM knowledge_chunk WHERE document_id=? AND version=? ORDER BY ordinal LIMIT ?",
      )
      .all(documentId, version, maxPassagesPerDocument) as Row[];
    for (const row of rows) add(row.ordinal);
  }
  return picked.sort((a, b) => a - b);
}

/** 只读资料库；项目库不复制文档正文，改版由项目引用自己标记待复核。 */
export function readKnowledgePassages(
  libraryFile: string | null,
  references: readonly {
    documentId: string;
    projectVersion: number | null;
    version: number | null;
  }[],
  queries: readonly string[],
): SectionKnowledgeMaterial {
  if (!references.length) return { passages: [], skipped: [] };
  const skip = (reason: KnowledgeSkipReason) => ({
    passages: [],
    skipped: references.map(({ documentId }) => ({ documentId, reason })),
  });
  if (!libraryFile || !existsSync(libraryFile)) return skip("missing");
  const db = new DatabaseSync(libraryFile, { readOnly: true });
  try {
    db.exec("BEGIN");
    if (!hasTable(db, "knowledge_document")) return skip("missing");
    const hasIndex = hasTable(db, "knowledge_fts");
    const terms = [
      ...new Set(
        queries
          .map((query) => query.replace(/\s+/g, " ").trim())
          .filter((query) => query.length >= minQueryLength),
      ),
    ].slice(0, maxQueries);
    const passages: KnowledgePassage[] = [];
    const skipped: SectionKnowledgeMaterial["skipped"] = [];
    let characters = 0;
    for (const {
      documentId,
      projectVersion,
      version: expectedVersion,
    } of references) {
      if (projectVersion === null) {
        skipped.push({ documentId, reason: "removed" });
        continue;
      }
      const document = db
        .prepare(
          "SELECT version,name,status FROM knowledge_document WHERE id=?",
        )
        .get(documentId) as Row | undefined;
      if (!document) {
        skipped.push({ documentId, reason: "missing" });
        continue;
      }
      if (document.status !== "ready") {
        skipped.push({ documentId, reason: "not_ready" });
        continue;
      }
      const version = Number(document.version);
      if (version !== projectVersion || version !== expectedVersion) {
        skipped.push({ documentId, reason: "changed" });
        continue;
      }
      const ordinals = pickOrdinals(db, documentId, version, terms, hasIndex);
      let added = 0;
      for (const ordinal of ordinals) {
        const chunk = db
          .prepare(
            "SELECT heading,text,location FROM knowledge_chunk WHERE document_id=? AND version=? AND ordinal=?",
          )
          .get(documentId, version, ordinal) as Row | undefined;
        if (!chunk) continue;
        const text = String(chunk.text);
        if (characters + text.length > maxKnowledgeCharacters) continue;
        characters += text.length;
        passages.push({
          documentId,
          documentVersion: version,
          documentTitle: String(document.name),
          heading: typeof chunk.heading === "string" ? chunk.heading : null,
          text,
          location: String(chunk.location),
        });
        added++;
      }
      if (!added)
        skipped.push({
          documentId,
          reason: ordinals.length ? "budget" : "not_ready",
        });
    }
    return { passages, skipped };
  } finally {
    db.close();
  }
}
