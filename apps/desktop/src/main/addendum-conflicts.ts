import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  ADDENDUM_DECISIONS,
  type AddendumConflict,
  type AddendumDecisionKind,
  type SourceConflictModelFinding,
} from "@chengtou/contracts";
import { hasTable } from "./infra/db/table-columns";
import {
  addendumBlockKey,
  classifyAddendumBlock,
  sourceRef,
} from "./addendum-rules";
import { readConflictModelBasis } from "./modules/ingest/conflict-model-basis";
import { latestCompletedConflictRun } from "./modules/ingest/conflict-model-runs";
import { listSources } from "./project-sources";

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

/** 最近一次仍对应当前依据的模型识别结果；依据变化后旧结果不再参与对照。 */
function modelFindings(
  db: DatabaseSync,
  files: ReturnType<typeof listSources>,
): Map<string, SourceConflictModelFinding> {
  const basis = readConflictModelBasis(db, files);
  if (basis.status !== "ready") return new Map();
  const completed = latestCompletedConflictRun(db);
  if (!completed || completed.basisKey !== basis.basisKey) return new Map();
  return new Map(completed.findings.map((finding) => [finding.key, finding]));
}

/** 按当前原文代次和角色列出补遗、澄清条款及其决议。 */
export function addendumConflicts(db: DatabaseSync): AddendumConflict[] {
  const files = listSources(db).filter((file) => file.generation > 0);
  const originals = files.filter((file) => file.role === "tender");
  const revised = files.filter(
    (file) => file.role === "addendum" || file.role === "clarification",
  );
  if (!revised.length) return [];
  const decisions = savedDecisions(db);
  const findings = modelFindings(db, files);
  const conflicts: AddendumConflict[] = [];
  for (const file of revised) {
    for (const block of file.blocks) {
      const rule = classifyAddendumBlock(block, originals);
      const key = addendumBlockKey(file, block);
      const finding = findings.get(key);
      // 本地规则优先：模型只补充规则没识别的块，或规则没定位到原文的条款。
      const modelOriginal =
        rule.flagged && rule.original ? undefined : finding?.original;
      const original = rule.flagged
        ? (rule.original ?? modelOriginal)
        : modelOriginal;
      if (!rule.flagged && !finding) continue;
      conflicts.push({
        key,
        kind: rule.flagged ? rule.kind : finding!.kind,
        origin: !rule.flagged || modelOriginal ? "model" : "rule",
        ...(rule.flagged && rule.clause ? { clause: rule.clause } : {}),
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
