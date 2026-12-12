import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { KnowledgeUsage } from "@chengtou/contracts";
import { hasTable } from "../../infra/db/table-columns";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import { entryId } from "./field-rules";

/** 只看每节最新的计划、成功候选和已采用正文，排除已被替代的历史版本。 */
function referencedChapters(db: DatabaseSync, id: string) {
  const rows = db
    .prepare(
      `
    SELECT p.chapter_id FROM section_writing_plan p
    WHERE p.sequence=(SELECT max(sequence) FROM section_writing_plan WHERE chapter_id=p.chapter_id)
      AND EXISTS (SELECT 1 FROM json_each(p.plan_json,'$.knowledgeIds') WHERE value=?)
    UNION
    SELECT c.chapter_id FROM dependency d
    JOIN section_adoption a ON a.id=d.owner_id
    JOIN section_candidate c ON c.id=a.candidate_id
    WHERE d.owner_type='section_adoption' AND (
      (d.dep_type='knowledge' AND d.dep_id=?) OR
      (d.dep_type='fact' AND EXISTS (SELECT 1 FROM dependency f
        WHERE f.owner_type='fact_item' AND f.owner_id=d.dep_id AND f.dep_type='knowledge' AND f.dep_id=?))
    )
      AND a.sequence=(SELECT max(a2.sequence) FROM section_adoption a2
        JOIN section_candidate c2 ON c2.id=a2.candidate_id WHERE c2.chapter_id=c.chapter_id)
    UNION
    SELECT r.chapter_id FROM section_model_run r
    WHERE r.status='completed' AND r.sequence=(
      SELECT max(sequence) FROM section_model_run WHERE chapter_id=r.chapter_id AND status='completed')
      AND EXISTS (SELECT 1 FROM json_each(r.body_json,'$.knowledge') WHERE json_extract(value,'$.documentId')=?)
  `,
    )
    .all(id, id, id, id);
  if (!rows.length) return [];
  const titles = new Map(
    readWritingOutlineFromDatabase(db).map((node) => [
      node.id,
      node.number + " " + node.title,
    ]),
  );
  return rows.map(
    (row) => titles.get(String(row.chapter_id)) ?? "已移出目录的章节",
  );
}

/** 删除确认只读扫描已登记的项目（含归档和自选目录），不打开或迁移项目。 */
export function readKnowledgeUsage(
  projects: readonly { id: string; folder: string }[],
  documentId: unknown,
): KnowledgeUsage {
  const id = entryId(documentId);
  if (!id) throw new Error("知识文档编号无效");
  const usage: KnowledgeUsage = { projects: [], unavailable: 0 };
  for (const project of projects) {
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(join(project.folder, "project.db"), {
        readOnly: true,
      });
      db.exec("BEGIN");
      if (!hasTable(db, "knowledge_reference")) continue;
      const row = db
        .prepare("SELECT name FROM project WHERE id=?")
        .get(project.id);
      if (!row) throw new Error("项目编号不符");
      const referenced = db
        .prepare("SELECT 1 FROM knowledge_reference WHERE document_id=?")
        .get(id);
      const chapters = referencedChapters(db, id);
      if (referenced || chapters.length)
        usage.projects.push({
          projectId: project.id,
          name: String(row.name),
          chapters,
        });
    } catch {
      usage.unavailable++;
    } finally {
      db?.close();
    }
  }
  return usage;
}
