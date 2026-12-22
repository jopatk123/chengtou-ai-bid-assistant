import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  SINGLE_SCOPE_ID,
  type RangePreview,
  type WorkingCopy,
} from "@chengtou/contracts";
import { addendumConflicts } from "../analysis/addendum-conflicts";
import { scopeOptions } from "./bid-scopes";
import { listSources } from "../ingest/project-sources";
import { normalizedMarkdown } from "../analysis/normalized-markdown";

function draft(db: DatabaseSync): { copy: WorkingCopy; pending: number } {
  const options = scopeOptions(db);
  // 单标段：整份文件就是范围，没有候选可找。
  const chosen = options.single
    ? options.confirmedId === SINGLE_SCOPE_ID
      ? { id: SINGLE_SCOPE_ID, name: "全部内容" }
      : undefined
    : options.candidates.find((c) => c.id === options.confirmedId);
  if (!options.ready || !chosen)
    throw new Error("请先转换全部源文件并确认所选标段");
  const conflicts = addendumConflicts(db);
  const decided = conflicts.flatMap((conflict) =>
    conflict.decision === "pending"
      ? []
      : [{ key: conflict.key, decision: conflict.decision }],
  );
  // 落选的一方不再进入工作副本：以补遗为准时去掉原文条款，保留原文时去掉补遗条款。
  const dropped = new Set(
    conflicts.flatMap((conflict) => {
      if (conflict.decision === "pending") return [];
      const losing =
        conflict.decision === "adopt_revised"
          ? conflict.original
          : conflict.revised;
      return losing
        ? [`${losing.fileId}:${losing.generation}:${losing.ordinal}`]
        : [];
    }),
  );
  const files = listSources(db).map((file) => {
    const candidates = options.candidates.filter(
      (candidate) => candidate.source.fileId === file.id,
    );
    const anchors = new Map(
      candidates.map((candidate) => [candidate.source.ordinal, candidate]),
    );
    if (anchors.size !== candidates.length)
      throw new Error("多个标段共用同一原文块，暂不能按标题区分");
    const stack: { level: number; scopeId: string }[] = [];
    const blocks = file.blocks.filter((block) => {
      if (dropped.has(`${file.id}:${file.generation}:${block.ordinal}`))
        return false;
      if (block.kind === "heading") {
        const level = block.level ?? 1;
        while (stack.length && stack[stack.length - 1].level >= level)
          stack.pop();
      }
      const anchor = anchors.get(block.ordinal);
      if (anchor) {
        if (block.kind !== "heading")
          throw new Error("标段出处缺少标题边界，暂不能自动生成工作副本");
        stack.push({ level: block.level ?? 1, scopeId: anchor.id });
      }
      return !stack.length || stack[stack.length - 1].scopeId === chosen.id;
    });
    return {
      id: file.id,
      name: file.name,
      generation: file.generation,
      blocks,
    };
  });
  return {
    copy: {
      revision: options.revision,
      scopeId: chosen.id,
      name: chosen.name,
      files,
      addendumDecisions: decided,
    },
    pending: conflicts.length - decided.length,
  };
}

function preview(db: DatabaseSync): RangePreview {
  const pendingAddenda = addendumConflicts(db).filter(
    (conflict) => conflict.decision === "pending",
  ).length;
  if (
    db.prepare("SELECT status FROM step_state WHERE step_key='import'").get()
      ?.status === "completed"
  ) {
    const row = db
      .prepare("SELECT * FROM scope_version ORDER BY version DESC LIMIT 1")
      .get();
    if (!row) throw new Error("已确认范围缺少快照");
    return {
      version: Number(row.version),
      token: String(row.token),
      copy: JSON.parse(String(row.payload_json)) as WorkingCopy,
      pendingAddenda,
    };
  }
  const { copy, pending } = draft(db);
  return {
    copy,
    token: createHash("sha256").update(JSON.stringify(copy)).digest("hex"),
    version: null,
    pendingAddenda: pending,
  };
}

export function previewRange(folder: string): RangePreview {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return preview(db);
  } finally {
    db.close();
  }
}

function publishMarkdown(folder: string, version: number, copy: WorkingCopy) {
  const path = join(folder, "sources/working", `scope-${version}.md`);
  const lines = [`# ${copy.name}`];
  for (const file of copy.files) {
    if (!file.blocks.length) continue;
    lines.push(`## ${file.name}（第 ${file.generation} 代）`);
    for (const block of file.blocks)
      lines.push(
        `出处：${file.id} / ${file.generation} / ${block.ordinal}`,
        normalizedMarkdown([block]).trimEnd(),
      );
  }
  writeFileSync(path + ".tmp", lines.join("\n\n") + "\n");
  renameSync(path + ".tmp", path);
}

export function confirmRange(folder: string, token: string): number {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const current = preview(db);
    if (current.token !== token) throw new Error("工作范围已变化，请重新核对");
    if (current.version !== null) return current.version;
    if (current.pendingAddenda)
      throw new Error(`还有 ${current.pendingAddenda} 条补遗条款待确认`);
    const now = new Date().toISOString();
    const row = db
      .prepare(
        "INSERT INTO scope_version(token,payload_json,confirmed_at) VALUES (?,?,?)",
      )
      .run(token, JSON.stringify(current.copy), now);
    const version = Number(row.lastInsertRowid);
    publishMarkdown(folder, version, current.copy);
    db.exec("UPDATE step_state SET status='completed' WHERE step_key='import'");
    db.prepare("UPDATE project SET updated_at=?").run(now);
    db.exec("COMMIT");
    return version;
  } finally {
    db.close();
  }
}

export function recoverWorkingCopies(db: DatabaseSync, folder: string) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const dir = join(folder, "sources/working");
    mkdirSync(dir, { recursive: true });
    const versions = db.prepare("SELECT version FROM scope_version").all();
    const names = new Set(versions.map((row) => `scope-${row.version}.md`));
    for (const file of readdirSync(dir)) {
      if (/^scope-\d+\.md(?:\.tmp)?$/.test(file) && !names.has(file))
        rmSync(join(dir, file), { force: true });
    }
    for (const { version } of versions) {
      if (existsSync(join(dir, `scope-${version}.md`))) continue;
      const row = db
        .prepare("SELECT payload_json FROM scope_version WHERE version=?")
        .get(version)!;
      publishMarkdown(
        folder,
        Number(version),
        JSON.parse(String(row.payload_json)) as WorkingCopy,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
