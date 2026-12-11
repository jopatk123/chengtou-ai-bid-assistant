import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import type { FactReferences } from "@chengtou/contracts";
import { hasTable } from "../../infra/db/table-columns";
import { currentDependencyVersion } from "../dependencies/dependency";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";

type Row = Record<string, SQLOutputValue>;

/**
 * 每章只取当前采用的那一版正文所引用的事实；更早的采用已不在正文里。
 * 章节标题取当前写作目录，章节已不在目录里时标题为空，由界面提示。
 */
export function readFactReferencesFromDatabase(
  db: DatabaseSync,
): FactReferences {
  if (!hasTable(db, "dependency")) return {};
  const labels = new Map(
    readWritingOutlineFromDatabase(db).map(
      ({ id, number, title }) => [id, `${number} ${title}`] as const,
    ),
  );
  const rows = db
    .prepare(
      `SELECT c.chapter_id AS chapter_id, d.dep_id AS fact_id, d.dep_version AS dep_version
       FROM dependency d
       JOIN section_adoption a ON a.id = d.owner_id
       JOIN section_candidate c ON c.id = a.candidate_id
       WHERE d.owner_type='section_adoption' AND d.dep_type='fact'
         AND a.sequence = (
           SELECT MAX(a2.sequence) FROM section_adoption a2
           JOIN section_candidate c2 ON c2.id = a2.candidate_id
           WHERE c2.chapter_id = c.chapter_id
         )
       ORDER BY c.chapter_id, d.dep_id`,
    )
    .all() as Row[];

  const references: FactReferences = {};
  for (const row of rows) {
    const factId = String(row.fact_id);
    const chapterId = String(row.chapter_id);
    (references[factId] ??= []).push({
      chapterId,
      chapterLabel: labels.get(chapterId) ?? null,
      needsReview:
        currentDependencyVersion(db, { type: "fact", id: factId }) !==
        Number(row.dep_version),
    });
  }
  return references;
}

export function readFactReferences(folder: string): FactReferences {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readFactReferencesFromDatabase(db);
  } finally {
    db.close();
  }
}
