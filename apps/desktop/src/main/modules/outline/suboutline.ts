import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import type {
  ConfirmSuboutlineRequest,
  ConfirmSuboutlineResult,
  SuboutlineSnapshot,
  SuboutlineState,
  TechnicalScores,
} from "@chengtou/contracts";
import { readAnalysisFromDatabase } from "../../analysis-results";
import { buildNodes, InvalidNodes } from "./section-nodes";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";

function snapshot(row: Record<string, SQLOutputValue>): SuboutlineSnapshot {
  return {
    id: String(row.id),
    rootId: String(row.root_id),
    outlineConfirmationId: String(row.outline_confirmation_id),
    savedAt: String(row.saved_at),
    nodes: JSON.parse(String(row.nodes_json)) as SuboutlineSnapshot["nodes"],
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
