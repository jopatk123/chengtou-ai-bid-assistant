import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import type {
  ConfirmSuboutlineRequest,
  ConfirmSuboutlineResult,
  SuboutlineNode,
  SuboutlineSnapshot,
  SuboutlineState,
  TechnicalScores,
} from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "../../analysis-results";
import { isDocumentCharacter } from "../../document-text";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";

const maxNodes = 60;

function snapshot(row: Record<string, SQLOutputValue>): SuboutlineSnapshot {
  return {
    id: String(row.id),
    rootId: String(row.root_id),
    outlineConfirmationId: String(row.outline_confirmation_id),
    savedAt: String(row.saved_at),
    nodes: JSON.parse(String(row.nodes_json)) as SuboutlineNode[],
  };
}

export function latestSuboutlines(
  db: DatabaseSync,
): Map<string, SuboutlineSnapshot> {
  const rows = db
    .prepare(
      `SELECT s.* FROM suboutline_confirmation s
     JOIN (SELECT root_id,max(sequence) AS sequence FROM suboutline_confirmation GROUP BY root_id) l
     ON s.sequence=l.sequence`,
    )
    .all();
  return new Map(rows.map((row) => [String(row.root_id), snapshot(row)]));
}

function readState(db: DatabaseSync, rootId: string): SuboutlineState {
  const outline = readOutlineSelectionFromDatabase(db);
  const row = db
    .prepare(
      "SELECT * FROM suboutline_confirmation WHERE root_id=? ORDER BY sequence DESC LIMIT 1",
    )
    .get(rootId);
  const saved = row ? snapshot(row) : null;
  const confirmation = outline.confirmation;
  let status: SuboutlineState["status"] = "ready";
  if (!confirmation) status = "outline_required";
  else if (outline.needsReview) status = "outline_stale";
  else if (!confirmation.snapshot.chapters.some(({ id }) => id === rootId))
    status = "root_excluded";

  const scoreTitles: string[] = [];
  if (status === "ready" && confirmation) {
    const covered = new Set(
      confirmation.snapshot.coverage
        .filter(
          ({ decision }) =>
            decision?.kind === "chapter" && decision.chapterId === rootId,
        )
        .map(({ scoreId }) => scoreId),
    );
    const scores = readAnalysisFromDatabase<TechnicalScores>(
      db,
      "techRequirements",
    );
    for (const item of scores.result?.payload?.items ?? []) {
      if (covered.has(item.id) && item.name.trim())
        scoreTitles.push(item.name.trim());
    }
  }
  return {
    status,
    outlineConfirmationId: confirmation?.id ?? null,
    saved,
    needsReview:
      saved !== null &&
      saved.nodes.length > 0 &&
      (status !== "ready" || saved.outlineConfirmationId !== confirmation?.id),
    scoreTitles,
  };
}

export function readSuboutline(
  folder: string,
  rootId: string,
): SuboutlineState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readState(db, rootId);
  } finally {
    db.close();
  }
}

class InvalidNodes extends Error {}

function buildNodes(
  raw: unknown,
  saved: SuboutlineSnapshot | null,
): SuboutlineNode[] {
  if (!Array.isArray(raw) || raw.length > maxNodes)
    throw new InvalidNodes("二三级目录最多 60 个节点。");

  const known = new Set(
    saved?.nodes.flatMap((node) => [
      node.id,
      ...node.children.map(({ id }) => id),
    ]),
  );
  const assigned = new Set<string>();
  let count = 0;
  function leaf(value: unknown, titles: Set<string>) {
    if (!value || typeof value !== "object")
      throw new InvalidNodes("目录节点格式无效。");
    const entry = value as Record<string, unknown>;
    if (typeof entry.title !== "string")
      throw new InvalidNodes("请为每个节点填写标题。");
    const title = entry.title.trim();
    if (
      !title ||
      title.length > 120 ||
      /[\r\n\t]/u.test(title) ||
      [...title].some((char) => !isDocumentCharacter(char.codePointAt(0)!))
    )
      throw new InvalidNodes("标题须为一行，长度为 1 至 120 个字符。");
    if (titles.has(title)) throw new InvalidNodes("同一级的标题不能重复。");
    titles.add(title);
    const id = entry.id ?? randomUUID();
    if (
      typeof id !== "string" ||
      (entry.id !== undefined && !known.has(id)) ||
      assigned.has(id)
    )
      throw new InvalidNodes("节点编号已变化或重复，请重新读取。");
    assigned.add(id);
    count++;
    return { id, title, children: entry.children };
  }

  const titles = new Set<string>();
  return raw.map((entry) => {
    const { id, title, children } = leaf(entry, titles);
    if (!Array.isArray(children) || children.length > maxNodes)
      throw new InvalidNodes("三级目录格式无效。");
    const childTitles = new Set<string>();
    const leaves = children.map((child) => {
      const result = leaf(child, childTitles);
      if (result.children !== undefined)
        throw new InvalidNodes("目录最多支持三级。");
      return { id: result.id, title: result.title };
    });
    if (count > maxNodes) throw new InvalidNodes("二三级目录最多 60 个节点。");
    return { id, title, children: leaves };
  });
}

export function confirmSuboutline(
  folder: string,
  rootId: string,
  request: ConfirmSuboutlineRequest,
): ConfirmSuboutlineResult {
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const state = readState(db, rootId);
    if (
      !request ||
      state.status !== "ready" ||
      request.outlineConfirmationId !== state.outlineConfirmationId ||
      request.expectedSnapshotId !== (state.saved?.id ?? null)
    )
      return {
        status: "changed",
        message: "一级目录或本章子目录已变化，请重新读取。",
      };
    const nodes = buildNodes(request.nodes, state.saved);
    if (
      !state.needsReview &&
      JSON.stringify(state.saved?.nodes ?? []) === JSON.stringify(nodes)
    ) {
      db.exec("COMMIT");
      return { status: "saved", state };
    }
    const id = randomUUID();
    const savedAt = new Date().toISOString();
    db.prepare(
      "INSERT INTO suboutline_confirmation(id,root_id,outline_confirmation_id,parent_id,nodes_json,saved_at) VALUES(?,?,?,?,?,?)",
    ).run(
      id,
      rootId,
      request.outlineConfirmationId,
      request.expectedSnapshotId,
      JSON.stringify(nodes),
      savedAt,
    );
    db.prepare("UPDATE project SET updated_at=?").run(savedAt);
    db.exec("COMMIT");
    return {
      status: "saved",
      state: {
        ...state,
        needsReview: false,
        saved: {
          id,
          rootId,
          outlineConfirmationId: request.outlineConfirmationId,
          nodes,
          savedAt,
        },
      },
    };
  } catch (error) {
    if (error instanceof InvalidNodes)
      return { status: "invalid", message: error.message };
    throw error;
  } finally {
    db.close();
  }
}
