import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AddProjectKnowledgeResult,
  ProjectKnowledgeReference,
  RemoveProjectKnowledgeResult,
} from "@chengtou/contracts";
import { migrateProject } from "../../project-schema";
import { hasTable } from "../../infra/db/table-columns";
import { withLibrary } from "./library-db";
import { entryId } from "./field-rules";
import { knowledgeDocumentMetadata } from "./knowledge";

type ReferenceRow = {
  document_id: string;
  document_version: number;
  title: string;
  category: string;
  referenced_at: string;
};

function readReference(row: ReferenceRow): ProjectKnowledgeReference {
  return {
    documentId: String(row.document_id),
    documentVersion: Number(row.document_version),
    title: String(row.title),
    category: String(row.category),
    referencedAt: String(row.referenced_at),
    currentVersion: null,
    stale: true,
    missing: true,
  };
}

export function listProjectKnowledgeReferences(
  projectFolder: string,
  libraryFile: string,
): ProjectKnowledgeReference[] {
  const db = new DatabaseSync(join(projectFolder, "project.db"), {
    readOnly: true,
  });
  let rows: ReferenceRow[];
  try {
    rows = hasTable(db, "knowledge_reference")
      ? (db
          .prepare(
            "SELECT document_id,document_version,title,category,referenced_at FROM knowledge_reference ORDER BY referenced_at DESC,document_id",
          )
          .all() as unknown as ReferenceRow[])
      : [];
  } finally {
    db.close();
  }
  if (!rows.length) return [];
  return withLibrary(libraryFile, (library) => {
    const current = new Map<string, { version: number; status: string }>();
    for (const row of library
      .prepare(
        "SELECT id,version,status FROM knowledge_document WHERE id IN (SELECT value FROM json_each(?))",
      )
      .all(JSON.stringify(rows.map((row) => row.document_id))))
      current.set(String(row.id), {
        version: Number(row.version),
        status: String(row.status),
      });
    return rows.map((row) => {
      const reference = readReference(row);
      const latest = current.get(reference.documentId);
      reference.currentVersion = latest?.version ?? null;
      reference.missing = !latest;
      reference.stale =
        !latest ||
        latest.status !== "ready" ||
        latest.version !== reference.documentVersion;
      return reference;
    });
  });
}

export function addProjectKnowledgeReference(
  projectFolder: string,
  libraryFile: string,
  documentId: unknown,
): AddProjectKnowledgeResult {
  const id = entryId(documentId);
  if (!id) return { status: "invalid" };
  const metadata = knowledgeDocumentMetadata(libraryFile, id);
  if (!metadata) return { status: "not_found" };
  const db = new DatabaseSync(join(projectFolder, "project.db"));
  try {
    migrateProject(db);
    db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const existing = db
        .prepare(
          "SELECT document_id,document_version,title,category,referenced_at FROM knowledge_reference WHERE document_id=?",
        )
        .get(id) as unknown as ReferenceRow | undefined;
      const now = new Date().toISOString();
      if (existing && Number(existing.document_version) === metadata.version) {
        db.exec("COMMIT");
        return {
          status: "already",
          reference: {
            ...readReference(existing),
            currentVersion: metadata.version,
            stale: false,
            missing: false,
          },
        };
      }
      db.prepare(
        `INSERT INTO knowledge_reference (document_id,document_version,title,category,referenced_at)
         VALUES (?,?,?,?,?)
         ON CONFLICT(document_id) DO UPDATE SET document_version=excluded.document_version,title=excluded.title,category=excluded.category,referenced_at=excluded.referenced_at`,
      ).run(id, metadata.version, metadata.title, metadata.category, now);
      const row = db
        .prepare(
          "SELECT document_id,document_version,title,category,referenced_at FROM knowledge_reference WHERE document_id=?",
        )
        .get(id) as unknown as ReferenceRow;
      db.exec("COMMIT");
      return {
        status: "added",
        reference: {
          ...readReference(row),
          currentVersion: metadata.version,
          stale: false,
          missing: false,
        },
      };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}

export function removeProjectKnowledgeReference(
  projectFolder: string,
  documentId: unknown,
): RemoveProjectKnowledgeResult {
  const id = entryId(documentId);
  if (!id) return { status: "invalid" };
  const db = new DatabaseSync(join(projectFolder, "project.db"));
  try {
    migrateProject(db);
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = db
        .prepare("DELETE FROM knowledge_reference WHERE document_id=?")
        .run(id);
      db.exec("COMMIT");
      return { status: result.changes > 0 ? "removed" : "not_found" };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}
