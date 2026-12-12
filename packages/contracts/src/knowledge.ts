/** 文档知识库（FR-LIB-06、FR-LIB-07）；项目只保存引用，不复制条目正文。 */
export type KnowledgeDocumentStatus = "indexing" | "ready" | "failed";

export interface KnowledgeDocument {
  id: string;
  name: string;
  category: string;
  tags: string[];
  sourceName: string;
  version: number;
  chunkCount: number;
  status: KnowledgeDocumentStatus;
  error: string | null;
  importedAt: string;
  updatedAt: string;
}

export interface KnowledgeChunk {
  documentId: string;
  version: number;
  ordinal: number;
  heading: string | null;
  headingLevel: number | null;
  text: string;
  /** 来源文件中的段落、表格或行范围，用于回到原件核对。 */
  location: string;
}

export interface KnowledgeSearchHit extends KnowledgeChunk {
  documentName: string;
  category: string;
  documentVersion: number;
}

export interface KnowledgeDetail {
  document: KnowledgeDocument;
  chunks: KnowledgeChunk[];
}

export interface ImportKnowledgeRequest {
  category: string;
  tags?: string[];
}

export type ImportKnowledgeResult =
  | { status: "cancelled" }
  | {
      status: "imported";
      documents: KnowledgeDocument[];
      duplicates: number;
      failures: {
        name: string;
        reason: "unsupported_file" | "too_large" | "unreadable" | "empty";
      }[];
    };

export interface SearchKnowledgeRequest {
  query: string;
  category?: string | null;
  limit?: number;
}

export type DeleteKnowledgeResult =
  { status: "deleted" } | { status: "not_found" };

/** 项目对知识条目的引用；版本变化、删除或失败都推导为待复核。 */
export interface ProjectKnowledgeReference {
  documentId: string;
  documentVersion: number;
  title: string;
  category: string;
  referencedAt: string;
  currentVersion: number | null;
  stale: boolean;
  missing: boolean;
}

export type AddProjectKnowledgeResult =
  | { status: "added"; reference: ProjectKnowledgeReference }
  | { status: "already"; reference: ProjectKnowledgeReference }
  | { status: "not_found" }
  | { status: "invalid" };

export type RemoveProjectKnowledgeResult =
  { status: "removed" } | { status: "not_found" } | { status: "invalid" };

/** 删除前供用户核对的本机已登记项目及其章节，不返回项目路径。 */
export interface KnowledgeUsage {
  projects: { projectId: string; name: string; chapters: string[] }[];
  unavailable: number;
}
