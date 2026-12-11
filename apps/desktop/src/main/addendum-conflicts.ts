import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  ADDENDUM_DECISIONS,
  type AddendumChangeKind,
  type AddendumConflict,
  type AddendumDecisionKind,
  type AddendumSourceRef,
  type ImportedDocx,
  type SourceBlock,
} from "@chengtou/contracts";
import { hasTable } from "./infra/db/table-columns";
import { listSources } from "./project-sources";

// 候选按当前原文即时计算：补遗块引用了原文条款号，或带改动关键词，才算一条待确认条款。
const CHANGE_KEYWORDS: [AddendumChangeKind, RegExp][] = [
  ["repeal", /废止|取消|作废|删除|不再执行|终止/u],
  ["modify", /修改|调整|变更|更改|改为|更正|修订/u],
  ["add", /补充|新增|增加|另行|增补/u],
];

const CLAUSE_REFERENCE =
  /第\s*([0-9一二三四五六七八九十百零〇]+(?:\s*\.\s*[0-9]+)*)\s*条|([0-9]+(?:\.[0-9]+){1,3})/gu;

function clauseReferences(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(CLAUSE_REFERENCE))
    found.add((match[1] ?? match[2]).replace(/\s+/gu, ""));
  return [...found];
}

function startsWithClause(text: string, clause: string): boolean {
  const escaped = clause.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(
    `^\\s*(?:第\\s*)?${escaped}\\s*(?:条|[、.．:：)）]|\\s|$)`,
    "u",
  ).test(text);
}

function changeKind(text: string): AddendumChangeKind | undefined {
  return CHANGE_KEYWORDS.find(([, pattern]) => pattern.test(text))?.[0];
}

function sourceRef(file: ImportedDocx, ordinal: number): AddendumSourceRef {
  return {
    fileId: file.id,
    generation: file.generation,
    ordinal,
    label: `${file.name} · 块 ${ordinal}`,
  };
}

/** 补遗块引用的第一个能在招标原文里定位的条款号及其出处。 */
function locateOriginal(
  block: SourceBlock,
  originals: ImportedDocx[],
): { clause?: string; original?: AddendumSourceRef } {
  for (const clause of clauseReferences(block.text)) {
    for (const file of originals) {
      const found = file.blocks.find((candidate) =>
        startsWithClause(candidate.text, clause),
      );
      if (found) return { clause, original: sourceRef(file, found.ordinal) };
    }
  }
  return {};
}

function savedDecisions(db: DatabaseSync): Map<string, AddendumDecisionKind> {
  // 读取可能发生在尚未升级的项目库上，没有决议表时按全部待确认处理。
  if (!hasTable(db, "addendum_decision")) return new Map();
  return new Map(
    db
      .prepare("SELECT conflict_key, decision FROM addendum_decision")
      .all()
      .map((row) => [
        String(row.conflict_key),
        String(row.decision) as AddendumDecisionKind,
      ]),
  );
}

/** 按当前原文代次和角色列出补遗、澄清条款及其决议。 */
export function addendumConflicts(db: DatabaseSync): AddendumConflict[] {
  const files = listSources(db).filter((file) => file.generation > 0);
  const originals = files.filter((file) => file.role === "tender");
  const revised = files.filter((file) => file.role !== "tender");
  if (!revised.length) return [];
  const decisions = savedDecisions(db);
  const conflicts: AddendumConflict[] = [];
  for (const file of revised) {
    for (const block of file.blocks) {
      const { clause, original } = locateOriginal(block, originals);
      const kind = changeKind(block.text);
      // 补遗的章节标题只在引用了原文条款号时才算条款，避免把「一、修改内容」当成改动。
      if (block.kind === "heading" && !clause) continue;
      if (!kind && !clause) continue;
      const key = `${file.id}:${file.generation}:${block.ordinal}`;
      conflicts.push({
        key,
        kind: kind ?? "modify",
        ...(clause ? { clause } : {}),
        change: block.text.trim(),
        revised: sourceRef(file, block.ordinal),
        ...(original ? { original } : {}),
        decision: decisions.get(key) ?? "pending",
      });
    }
  }
  return conflicts;
}

export function listAddendumConflicts(folder: string): AddendumConflict[] {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return addendumConflicts(db);
  } finally {
    db.close();
  }
}

/** 记录一条条款的决议；决议变化后已锁定的导入步骤转为待复核。 */
export function decideAddendumConflict(
  folder: string,
  key: string,
  decision: AddendumDecisionKind,
): void {
  if (!ADDENDUM_DECISIONS.includes(decision)) throw new Error("补遗决议无效");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    if (!addendumConflicts(db).some((conflict) => conflict.key === key))
      throw new Error("补遗条款不存在或已变化，请刷新后重试");
    const now = new Date().toISOString();
    const changed = db
      .prepare(
        `INSERT INTO addendum_decision(conflict_key,decision,decided_at) VALUES (?,?,?)
        ON CONFLICT(conflict_key) DO UPDATE SET decision=excluded.decision, decided_at=excluded.decided_at
        WHERE decision<>excluded.decision`,
      )
      .run(key, decision, now);
    if (Number(changed.changes)) {
      db.exec(
        "UPDATE step_state SET status=CASE WHEN status IN ('completed','stale') THEN 'stale' ELSE 'in_progress' END WHERE step_key='import'",
      );
      db.prepare("UPDATE project SET updated_at=?").run(now);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.close();
  }
}
