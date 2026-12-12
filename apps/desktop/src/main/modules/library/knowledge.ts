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
  DeleteKnowledgeResult,
  ImportKnowledgeResult,
  KnowledgeChunk,
  KnowledgeDetail,
  KnowledgeDocument,
  KnowledgeDocumentStatus,
  KnowledgeSearchHit,
} from "@chengtou/contracts";
import { entryId } from "./field-rules";
import { withLibrary } from "./library-db";
import {
  extractKnowledgeChunks,
  KnowledgeImportError,
  type KnowledgeChunkDraft,
} from "./knowledge-import";
import {
  normalizeKnowledgeImport,
  normalizeKnowledgeSearch,
} from "./knowledge-request";
import { parseStringArray } from "./row-values";

const ALLOWED_EXTENSIONS = new Set([".docx", ".md", ".txt"]);
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const STORED_SOURCE = /^knowledge\/sources\/[a-f0-9-]+\.(docx|md|txt)$/;
const DOCUMENT_COLUMNS =
  "id,name,category,tags_json,source_name,version,chunk_count,status,error,imported_at,updated_at";

/** 当前进程正在异步解析的导入；读列表时不把这些记录误判为中断。 */
const activeImports = new Set<string>();

type Row = Record<string, unknown>;

function readDocument(row: Row): KnowledgeDocument {
  return {
    id: String(row.id),
    name: String(row.name),
    category: String(row.category),
    tags: parseStringArray(row.tags_json),
    sourceName: String(row.source_name),
    version: Number(row.version),
    chunkCount: Number(row.chunk_count),
    status: String(row.status) as KnowledgeDocumentStatus,
    error:
      row.error === null || row.error === undefined ? null : String(row.error),
    importedAt: String(row.imported_at),
    updatedAt: String(row.updated_at),
  };
}

/** 应用重启后，上一次停在解析中的导入无法继续，改为可见的失败状态供用户重试。 */
function recoverInterruptedImports(db: DatabaseSync): void {
  if (activeImports.size === 0) {
    db.prepare(
      "UPDATE knowledge_document SET status='failed',error=?,updated_at=? WHERE status='indexing'",
    ).run("导入中断，请删除后重新导入", new Date().toISOString());
    return;
  }
  const placeholders = [...activeImports].map(() => "?").join(",");
  db.prepare(
    `UPDATE knowledge_document SET status='failed',error=?,updated_at=? WHERE status='indexing' AND id NOT IN (${placeholders})`,
  ).run(
    "导入中断，请删除后重新导入",
    new Date().toISOString(),
    ...activeImports,
  );
}

export function listKnowledgeDocuments(file: string): KnowledgeDocument[] {
  return withLibrary(file, (db) => {
    recoverInterruptedImports(db);
    return db
      .prepare(
        `SELECT ${DOCUMENT_COLUMNS} FROM knowledge_document ORDER BY imported_at DESC,id`,
      )
      .all()
      .map(readDocument);
  });
}

export function knowledgeDocumentVersion(
  file: string,
  documentId: unknown,
): { id: string; version: number; status: KnowledgeDocumentStatus } | null {
  const id = entryId(documentId);
  if (!id) return null;
  return withLibrary(file, (db) => {
    recoverInterruptedImports(db);
    const row = db
      .prepare("SELECT id,version,status FROM knowledge_document WHERE id=?")
      .get(id);
    return row
      ? {
          id: String(row.id),
          version: Number(row.version),
          status: String(row.status) as KnowledgeDocumentStatus,
        }
      : null;
  });
}

export function knowledgeDocumentMetadata(
  file: string,
  documentId: unknown,
): { id: string; title: string; category: string; version: number } | null {
  const id = entryId(documentId);
  if (!id) return null;
  return withLibrary(file, (db) => {
    recoverInterruptedImports(db);
    const row = db
      .prepare(
        "SELECT id,name,category,version FROM knowledge_document WHERE id=? AND status='ready'",
      )
      .get(id);
    return row
      ? {
          id: String(row.id),
          title: String(row.name),
          category: String(row.category),
          version: Number(row.version),
        }
      : null;
  });
}

function readChunk(row: Row): KnowledgeChunk {
  return {
    documentId: String(row.document_id),
    version: Number(row.version),
    ordinal: Number(row.ordinal),
    heading:
      row.heading === null || row.heading === undefined
        ? null
        : String(row.heading),
    headingLevel:
      row.heading_level === null || row.heading_level === undefined
        ? null
        : Number(row.heading_level),
    text: String(row.text),
    location: String(row.location),
  };
}

export function getKnowledgeDocument(
  file: string,
  documentId: unknown,
): KnowledgeDetail | null {
  const id = entryId(documentId);
  if (!id) return null;
  return withLibrary(file, (db) => {
    recoverInterruptedImports(db);
    const row = db
      .prepare(`SELECT ${DOCUMENT_COLUMNS} FROM knowledge_document WHERE id=?`)
      .get(id);
    if (!row) return null;
    const document = readDocument(row);
    const chunks = db
      .prepare(
        "SELECT document_id,version,ordinal,heading,heading_level,text,location FROM knowledge_chunk WHERE document_id=? AND version=? ORDER BY ordinal",
      )
      .all(id, document.version)
      .map(readChunk);
    return { document, chunks };
  });
}

export function searchKnowledge(
  file: string,
  request: unknown,
): KnowledgeSearchHit[] {
  const normalized = normalizeKnowledgeSearch(request);
  if (!normalized) return [];
  const { query, category, limit } = normalized;
  return withLibrary(file, (db) => {
    recoverInterruptedImports(db);
    const categoryFilter = category ? " AND d.category=?" : "";
    const categoryArgs = category ? [category] : [];
    const columns =
      "f.document_id,f.version,f.ordinal,f.heading,c.heading_level,f.text,c.location,d.name AS document_name,d.category AS document_category,d.version AS document_version";
    const from =
      "FROM knowledge_fts f JOIN knowledge_document d ON d.id=f.document_id AND d.version=f.version JOIN knowledge_chunk c ON c.document_id=f.document_id AND c.version=f.version AND c.ordinal=f.ordinal";
    const rows =
      query.length >= 3
        ? db
            .prepare(
              `SELECT ${columns} ${from} WHERE knowledge_fts MATCH ? AND d.status='ready'${categoryFilter} ORDER BY bm25(knowledge_fts),d.imported_at DESC LIMIT ?`,
            )
            .all(`"${query.replaceAll('"', '""')}"`, ...categoryArgs, limit)
        : db
            .prepare(
              `SELECT ${columns} ${from} WHERE d.status='ready'${categoryFilter} AND (instr(lower(f.title),lower(?))>0 OR instr(lower(coalesce(f.heading,'')),lower(?))>0 OR instr(lower(f.text),lower(?))>0) ORDER BY d.imported_at DESC LIMIT ?`,
            )
            .all(query, query, query, ...categoryArgs, limit);
    return rows.map((row) => ({
      ...readChunk(row),
      documentName: String(row.document_name),
      category: String(row.document_category),
      documentVersion: Number(row.document_version),
    }));
  });
}

type PlannedFile = {
  path: string;
  extension: string;
  sha256: string;
  name: string;
};

type ImportFailure = {
  name: string;
  reason: "unsupported_file" | "too_large" | "unreadable" | "empty";
};

function planFiles(paths: string[]): {
  planned: PlannedFile[];
  failures: ImportFailure[];
} {
  const planned: PlannedFile[] = [];
  const failures: ImportFailure[] = [];
  for (const path of paths) {
    const extension = extname(path).toLowerCase();
    const name = basename(path);
    if (!ALLOWED_EXTENSIONS.has(extension)) {
      failures.push({ name, reason: "unsupported_file" });
      continue;
    }
    try {
      if (statSync(path).size > MAX_DOCUMENT_BYTES) {
        failures.push({ name, reason: "too_large" });
        continue;
      }
      planned.push({
        path,
        extension,
        name,
        sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
      });
    } catch {
      failures.push({ name, reason: "unreadable" });
    }
  }
  return { planned, failures };
}

function insertChunks(
  db: DatabaseSync,
  documentId: string,
  version: number,
  title: string,
  chunks: KnowledgeChunkDraft[],
): void {
  db.prepare("DELETE FROM knowledge_fts WHERE document_id=? AND version=?").run(
    documentId,
    version,
  );
  db.prepare(
    "DELETE FROM knowledge_chunk WHERE document_id=? AND version=?",
  ).run(documentId, version);
  const chunk = db.prepare(
    "INSERT INTO knowledge_chunk (document_id,version,ordinal,heading,heading_level,text,location) VALUES (?,?,?,?,?,?,?)",
  );
  const fts = db.prepare(
    "INSERT INTO knowledge_fts (document_id,version,ordinal,title,heading,text) VALUES (?,?,?,?,?,?)",
  );
  for (const item of chunks) {
    chunk.run(
      documentId,
      version,
      item.ordinal,
      item.heading,
      item.headingLevel,
      item.text,
      item.location,
    );
    fts.run(documentId, version, item.ordinal, title, item.heading, item.text);
  }
}

/** 导入分两段提交：先登记来源，再原子写入分块和索引；中断后下次读取会标记失败。 */
export async function importKnowledgeDocuments(
  file: string,
  request: unknown,
  paths: string[],
): Promise<ImportKnowledgeResult> {
  const normalized = normalizeKnowledgeImport(request);
  if (!normalized || !paths.length)
    return { status: "imported", documents: [], duplicates: 0, failures: [] };
  const { planned, failures } = planFiles(paths);
  const documents: KnowledgeDocument[] = [];
  let duplicates = 0;

  for (const plan of planned) {
    const id = randomUUID();
    const relative = `knowledge/sources/${id}${plan.extension}`;
    const target = join(dirname(file), relative);
    const now = new Date().toISOString();
    let started = false;
    try {
      const begin = withLibrary(file, (db) => {
        recoverInterruptedImports(db);
        const existing = db
          .prepare("SELECT id FROM knowledge_document WHERE source_sha256=?")
          .get(plan.sha256);
        if (existing) return { status: "duplicate" as const };
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(plan.path, target);
        db.prepare(
          `INSERT INTO knowledge_document
           (id,name,category,tags_json,source_name,source_path,source_sha256,version,chunk_count,status,error,imported_at,updated_at)
           VALUES (?,?,?,?,?,?,?,1,0,'indexing',NULL,?,?)`,
        ).run(
          id,
          basename(plan.name, extname(plan.name)),
          normalized.category,
          JSON.stringify(normalized.tags),
          plan.name,
          relative,
          plan.sha256,
          now,
          now,
        );
        return { status: "started" as const };
      });
      if (begin.status === "duplicate") {
        duplicates += 1;
        continue;
      }
      started = true;
      activeImports.add(id);
      const chunks = await extractKnowledgeChunks(target);
      withLibrary(file, (db) => {
        const row = db
          .prepare("SELECT status FROM knowledge_document WHERE id=?")
          .get(id);
        if (!row || row.status !== "indexing")
          throw new Error("导入记录已变化");
        insertChunks(db, id, 1, plan.name, chunks);
        db.prepare(
          "UPDATE knowledge_document SET chunk_count=?,status='ready',error=NULL,updated_at=? WHERE id=?",
        ).run(chunks.length, new Date().toISOString(), id);
      });
      const document = getKnowledgeDocument(file, id)?.document;
      if (document) documents.push(document);
    } catch (error) {
      if (started) {
        const reason =
          error instanceof KnowledgeImportError ? error.reason : "unreadable";
        failures.push({ name: plan.name, reason });
        withLibrary(file, (db) => {
          db.prepare(
            "UPDATE knowledge_document SET status='failed',error=?,updated_at=? WHERE id=? AND status='indexing'",
          ).run(
            reason === "empty"
              ? "文档没有可导入的正文"
              : reason === "unsupported_file"
                ? "不支持的文件格式"
                : "无法读取文档，请确认文件未加密且可正常打开",
            new Date().toISOString(),
            id,
          );
        });
      } else {
        rmSync(target, { force: true });
        throw error;
      }
    } finally {
      activeImports.delete(id);
    }
  }
  return { status: "imported", documents, duplicates, failures };
}

export function deleteKnowledgeDocument(
  file: string,
  documentId: unknown,
): DeleteKnowledgeResult {
  const id = entryId(documentId);
  if (!id) return { status: "not_found" };
  const source = withLibrary(file, (db) => {
    recoverInterruptedImports(db);
    const row = db
      .prepare("SELECT source_path FROM knowledge_document WHERE id=?")
      .get(id);
    if (!row) return null;
    db.prepare("DELETE FROM knowledge_fts WHERE document_id=?").run(id);
    db.prepare("DELETE FROM knowledge_document WHERE id=?").run(id);
    return String(row.source_path);
  });
  if (source === null) return { status: "not_found" };
  if (STORED_SOURCE.test(source))
    rmSync(join(dirname(file), source), { force: true });
  return { status: "deleted" };
}

export function knowledgeDocumentPath(
  file: string,
  documentId: unknown,
): string | null {
  const id = entryId(documentId);
  if (!id) return null;
  return withLibrary(file, (db) => {
    recoverInterruptedImports(db);
    const row = db
      .prepare("SELECT source_path FROM knowledge_document WHERE id=?")
      .get(id);
    if (!row) return null;
    const relative = String(row.source_path);
    return STORED_SOURCE.test(relative) ? join(dirname(file), relative) : null;
  });
}
