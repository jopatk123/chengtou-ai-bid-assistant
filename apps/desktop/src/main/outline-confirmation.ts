import {
  workspace,
  workspaceKey,
  confirmSections,
} from "./modules/outline/workspace";
import { buildNodes } from "./modules/outline/section-nodes";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  OutlineSelectionBasis,
  OutlineSelectionConfirmation,
  OutlineSelectionReview,
  OutlineSelectionState,
} from "@chengtou/contracts";
import { normalizeChapter } from "./outline-draft";
import { readOutlineScoreMappingsFromDatabase } from "./outline-score-mapping";

function reviewSelection(db: DatabaseSync) {
  const state = readOutlineScoreMappingsFromDatabase(db);
  if (!state) return null;
  const { scopeVersion, analysisRevision, mappings } = state;
  const snapshot: OutlineSelectionBasis = {
    scopeVersion,
    analysisRevision,
    chapters: mappings.chapters,
    coverage: mappings.items,
  };
  const snapshotJson = JSON.stringify(snapshot);
  const review: OutlineSelectionReview = {
    ...snapshot,
    reviewKey: createHash("sha256").update(snapshotJson).digest("hex"),
    blockingScoreIds: snapshot.coverage
      .filter(
        ({ status }) => status === "unmapped" || status === "chapter_excluded",
      )
      .map(({ scoreId }) => scoreId),
  };
  return { review, snapshot, snapshotJson };
}

function latestConfirmation(db: DatabaseSync) {
  const row = db
    .prepare(
      "SELECT id, confirmed_at, review_key, snapshot_json FROM outline_confirmation ORDER BY sequence DESC LIMIT 1",
    )
    .get();
  if (!row) return null;
  const confirmation: OutlineSelectionConfirmation = {
    id: String(row.id),
    confirmedAt: String(row.confirmed_at),
    snapshot: JSON.parse(String(row.snapshot_json)) as OutlineSelectionBasis,
  };
  // 旧确认与旧草稿按同一规则补齐属性，避免仅升级应用就使正文和导出失效。
  const { snapshot } = confirmation;
  if (
    snapshot.chapters.some(
      (chapter) => !chapter.attribute || !chapter.contentMode,
    )
  ) {
    snapshot.chapters = snapshot.chapters.map(normalizeChapter);
    return {
      reviewKey: createHash("sha256")
        .update(JSON.stringify(snapshot))
        .digest("hex"),
      confirmation,
    };
  }
  return { reviewKey: row.review_key, confirmation };
}

export function readOutlineSelectionFromDatabase(
  db: DatabaseSync,
): OutlineSelectionState {
  const selection = reviewSelection(db);
  const latest = latestConfirmation(db);
  return {
    review: selection?.review ?? null,
    confirmation: latest?.confirmation ?? null,
    needsReview:
      latest !== null && latest.reviewKey !== selection?.review.reviewKey,
  };
}

export function readOutlineSelection(
  folder: string,
  withWorkspace = false,
): OutlineSelectionState {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    const state = readOutlineSelectionFromDatabase(db);
    if (withWorkspace) state.workspace = workspace(db, state);
    return state;
  } finally {
    db.close();
  }
}

export function confirmOutlineSelection(
  folder: string,
  reviewKey: string,
  expectedWorkspace?: string,
): OutlineSelectionConfirmation {
  if (typeof reviewKey !== "string" || !/^[a-f0-9]{64}$/.test(reviewKey))
    throw new Error("未取得有效的选章预览，请重新读取。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE",
    );
    const result = confirmInTransaction(db, reviewKey, expectedWorkspace);
    db.exec("COMMIT");
    return result;
  } finally {
    db.close();
  }
}

export function confirmSavedOutline(db: DatabaseSync) {
  const review = reviewSelection(db);
  if (!review) throw new Error("无法确认目录，请核对解析结果。");
  confirmInTransaction(db, review.review.reviewKey, workspaceKey(db));
}

function confirmInTransaction(
  db: DatabaseSync,
  reviewKey: string,
  expectedWorkspace?: string,
) {
  const selection = reviewSelection(db);
  if (!selection || selection.review.reviewKey !== reviewKey)
    throw new Error("选章、解析或评分映射已变化，请重新核对。");
  const { review, snapshot, snapshotJson } = selection;
  if (snapshot.chapters.length === 0)
    throw new Error("至少保存一个拟导出的一级章节。");
  if (review.blockingScoreIds.length > 0)
    throw new Error(
      "还有 " +
        review.blockingScoreIds.length +
        " 项技术评分未覆盖，请映射到已选章节或填写不适用理由。",
    );

  const latest = latestConfirmation(db);
  if (expectedWorkspace !== undefined && workspaceKey(db) !== expectedWorkspace)
    throw new Error("目录已变化，请重新核对。");
  if (latest?.reviewKey === reviewKey) {
    if (
      expectedWorkspace !== undefined &&
      workspace(db, readOutlineSelectionFromDatabase(db)).staleSections
    ) {
      const now = new Date().toISOString();
      confirmSections(db, snapshot.chapters, latest.confirmation.id, now);
      db.prepare("UPDATE project SET updated_at=?").run(now);
    }
    return latest.confirmation;
  }
  const id = randomUUID();
  const confirmedAt = new Date().toISOString();
  db.prepare(
    "INSERT INTO outline_confirmation (id, scope_version, analysis_revision, review_key, snapshot_json, confirmed_at) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(
    id,
    snapshot.scopeVersion,
    snapshot.analysisRevision,
    reviewKey,
    snapshotJson,
    confirmedAt,
  );
  if (expectedWorkspace !== undefined)
    confirmSections(db, snapshot.chapters, id, confirmedAt);
  // 兼容只确认一级章的旧调用，保留独立编辑过的子目录。
  else
    for (const chapter of snapshot.chapters) {
      if (chapter.contentMode !== "ai" || !chapter.sections?.length) continue;
      db.prepare(
        `INSERT INTO suboutline_confirmation(id,root_id,outline_confirmation_id,parent_id,nodes_json,saved_at)
       SELECT ?,?,?,NULL,?,? WHERE NOT EXISTS (SELECT 1 FROM suboutline_confirmation WHERE root_id=?)`,
      ).run(
        randomUUID(),
        chapter.id,
        id,
        JSON.stringify(buildNodes(chapter.sections, null)),
        confirmedAt,
        chapter.id,
      );
    }
  db.prepare("UPDATE project SET updated_at=?").run(confirmedAt);
  return { id, confirmedAt, snapshot };
}
