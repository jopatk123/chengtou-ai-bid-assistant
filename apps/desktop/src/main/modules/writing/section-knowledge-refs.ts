import type { DatabaseSync } from "node:sqlite";
import { dependenciesAreCurrent } from "../dependencies/dependency";
import { libraryPath } from "../library/library-location";
import { withKnowledgeVersions } from "../library/knowledge-versions";
import type { SectionKnowledgeRef } from "./section-model-material";

/**
 * 候选记下的知识引用是否仍是资料库当前版；采用和待复核都按这个口径判断。
 * 文档已删除或索引未完成同样视为变化。
 */
export function knowledgeRefsAreCurrent(
  db: DatabaseSync,
  refs: readonly SectionKnowledgeRef[],
): boolean {
  if (!refs.length) return true;
  return withKnowledgeVersions(libraryPath(), (knowledgeVersion) =>
    dependenciesAreCurrent(
      db,
      refs.map(({ documentId, version }) => ({
        type: "knowledge" as const,
        id: documentId,
        version,
      })),
      { knowledgeVersion },
    ),
  );
}
