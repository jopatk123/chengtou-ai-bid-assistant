import type { DatabaseSync } from "node:sqlite";
import { hasTable } from "../../infra/db/table-columns";
import { libraryPath } from "../library/library-location";
import { withKnowledgeVersions } from "../library/knowledge-versions";

// 只用标题与评分名称匹配项目已经引用的文档，不把整个资料库送给模型。
function terms(label: string) {
  const words = new Set<string>();
  for (const part of label
    .toLowerCase()
    .split(
      /技术方案|实施方案|工作方案|项目|方案|服务|管理|要求|评分|措施|[^\p{L}\p{N}]+/u,
    )) {
    for (let i = 0; i + 1 < part.length; i++) words.add(part.slice(i, i + 2));
  }
  return words;
}
export function rankReferences(
  labels: string[],
  documents: { id: string; title: string }[],
) {
  const topics = new Set(labels.flatMap((name) => [...terms(name)]));
  return documents
    .map((doc) => ({
      ...doc,
      hits: [...terms(doc.title)].filter((term) => topics.has(term)).length,
    }))
    .filter((doc) => doc.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map((doc) => doc.id);
}

export function recommendKnowledge(db: DatabaseSync, labels: string[]) {
  if (!hasTable(db, "knowledge_reference")) return [];
  const refs = db
    .prepare(
      "SELECT document_id,document_version,title FROM knowledge_reference ORDER BY referenced_at DESC,document_id",
    )
    .all();
  if (!refs.length) return [];
  return withKnowledgeVersions(libraryPath(), (lookup) =>
    rankReferences(
      labels,
      refs
        .filter(
          (row) =>
            lookup(String(row.document_id)) === Number(row.document_version),
        )
        .map((row) => ({
          id: String(row.document_id),
          title: String(row.title),
        })),
    ).slice(0, 3),
  );
}

export function suggestDiagram(title: string) {
  return /流程图|组织架构|组织机构图|架构图|应急流程|实施流程|技术路线图|网络拓扑|工艺流程/.test(
    title,
  );
}
