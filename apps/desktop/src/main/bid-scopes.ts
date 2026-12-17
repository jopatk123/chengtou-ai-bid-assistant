import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  SINGLE_SCOPE_ID,
  type ScopeOptions,
  type SourceBlock,
} from "@chengtou/contracts";

type Candidate = { name: string; ordinal: number };

// 本地只接受原文明示的标段标题，复杂表述留给后续模型识别。
const lotTitle =
  /^(?:第[一二三四五六七八九十百零〇两\d]+标段|标段[一二三四五六七八九十百零〇两\d]+)(?:\s*[:：、·—-]\s*\S.*)?$/u;
export function headingCandidates(blocks: SourceBlock[]): Candidate[] {
  return blocks
    .filter(
      (block) => block.kind === "heading" && lotTitle.test(block.text.trim()),
    )
    .map((block) => ({ name: block.text.trim(), ordinal: block.ordinal }));
}

// 调用者在发布原文代次的同一事务内保存识别结果，先逐条核对出处。
export function recordScopeCandidates(
  db: DatabaseSync,
  sourceId: string,
  generation: number,
  candidates: Candidate[],
) {
  const read = db.prepare(
    "SELECT content_json FROM source_block WHERE source_file_id=? AND generation=? AND ordinal=?",
  );
  const insert = db.prepare(
    "INSERT INTO bid_scope (source_file_id,generation,ordinal,name) VALUES (?,?,?,?)",
  );
  for (const item of candidates) {
    const row = read.get(sourceId, generation, item.ordinal);
    if (
      !row ||
      !item.name.trim() ||
      !(JSON.parse(String(row.content_json)) as SourceBlock).text.includes(
        item.name,
      )
    )
      throw new Error("标段名称与引用的原文不一致");
    insert.run(sourceId, generation, item.ordinal, item.name);
  }
}

export function scopeOptions(db: DatabaseSync): ScopeOptions {
  const inputs = db
    .prepare(
      "SELECT id,generation,role FROM source_file WHERE removed_at IS NULL ORDER BY id",
    )
    .all();
  const revision = createHash("sha256")
    .update(
      JSON.stringify(
        inputs.map(({ id, generation, role }) =>
          role === "attachment" ? { id, generation, role } : { id, generation },
        ),
      ),
    )
    .digest("hex");
  const candidates = db
    .prepare(
      `SELECT s.id,s.name,s.source_file_id,s.generation,s.ordinal,f.original_name
    FROM bid_scope s JOIN source_file f ON f.id=s.source_file_id AND f.generation=s.generation AND f.removed_at IS NULL AND f.role <> 'attachment'
    ORDER BY f.imported_at,f.id,s.ordinal,s.id`,
    )
    .all()
    .map((row) => ({
      id: String(row.id),
      name: String(row.name),
      source: {
        fileId: String(row.source_file_id),
        generation: Number(row.generation),
        ordinal: Number(row.ordinal),
        label: `${row.original_name} · 块 ${row.ordinal}`,
      },
    }));
  const saved = db
    .prepare("SELECT scope_id, whole FROM scope_choice WHERE revision=?")
    .get(revision);
  return {
    revision,
    candidates,
    // 没有编号标段时整份文件就是唯一范围，界面据此免选直接确认。
    single: candidates.length === 0,
    ready:
      inputs.length > 0 && inputs.every((row) => Number(row.generation) > 0),
    confirmedId: saved
      ? Number(saved.whole)
        ? SINGLE_SCOPE_ID
        : String(saved.scope_id)
      : null,
  };
}

export function projectScopes(folder: string): ScopeOptions {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return scopeOptions(db);
  } finally {
    db.close();
  }
}

export function confirmScope(
  folder: string,
  revision: string,
  scopeId: string,
) {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const current = scopeOptions(db);
    const whole = scopeId === SINGLE_SCOPE_ID;
    if (
      !current.ready ||
      current.revision !== revision ||
      // 「整份文件」只对没有编号标段的原文成立，避免绕过真正的选段。
      (whole
        ? !current.single
        : !current.candidates.some((c) => c.id === scopeId))
    )
      throw new Error("来源已变化或候选无效，请重新核对标段");
    if (current.confirmedId !== scopeId) {
      db.prepare(
        "INSERT INTO scope_choice(revision,scope_id,whole) VALUES (?,?,?) ON CONFLICT(revision) DO UPDATE SET scope_id=excluded.scope_id, whole=excluded.whole",
      ).run(revision, whole ? null : scopeId, whole ? 1 : 0);
      db.exec(
        "UPDATE step_state SET status='awaiting_confirmation' WHERE step_key='import' AND status IN ('completed','stale')",
      );
      db.prepare("UPDATE project SET updated_at=?").run(
        new Date().toISOString(),
      );
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
