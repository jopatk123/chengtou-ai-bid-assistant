import type { DatabaseSync } from "node:sqlite";
import type { SavedSectionPlan } from "@chengtou/contracts";
import { hasTable } from "../../infra/db/table-columns";
import { libraryPath } from "../library/library-location";
import { withKnowledgeVersions } from "../library/knowledge-versions";

/** 顺序与计划里的文档一致。项目引用可更新，旧计划保存的版本不可变。 */
export function planReferences(
  db: DatabaseSync,
  ids: readonly string[],
  versions?: readonly number[],
) {
  if (!ids.length) return [];
  const get = hasTable(db, "knowledge_reference")
    ? db.prepare(
        "SELECT document_version FROM knowledge_reference WHERE document_id=?",
      )
    : null;
  return ids.map((documentId, index) => {
    const row = get?.get(documentId);
    const projectVersion = row ? Number(row.document_version) : null;
    return {
      documentId,
      projectVersion,
      version: versions ? versions[index] : projectVersion,
    };
  });
}

export function planKnowledgeIsCurrent(
  db: DatabaseSync,
  saved: SavedSectionPlan,
) {
  if (!saved.plan.knowledgeIds.length) return true;
  const refs = planReferences(
    db,
    saved.plan.knowledgeIds,
    saved.knowledgeVersions,
  );
  return withKnowledgeVersions(libraryPath(), (lookup) =>
    refs.every(
      ({ documentId, version, projectVersion }) =>
        version !== null &&
        projectVersion === version &&
        lookup(documentId) === version,
    ),
  );
}

export function snapshotPlanKnowledge(
  db: DatabaseSync,
  ids: readonly string[],
) {
  if (!ids.length) return undefined;
  const refs = planReferences(db, ids);
  return withKnowledgeVersions(libraryPath(), (lookup) =>
    refs.map(({ documentId, projectVersion }) => {
      if (projectVersion === null)
        throw new Error("知识引用须来自项目已引用的资料库文档。");
      if (lookup(documentId) !== projectVersion)
        throw new Error("知识文档已变化，请先更新项目引用或取消勾选。");
      return projectVersion;
    }),
  );
}
