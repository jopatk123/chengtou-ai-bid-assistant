import { assembleDraftSnapshot } from "./draft-snapshot";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  factNeedsVerification,
  finalExportBlockers,
  type DraftExportMode,
  type DraftExportChapter,
  type DraftExportReview,
  type DraftExportStyle,
  type DraftExportWarning,
  type FrozenDraftExport,
  type TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import { isFigurePlaceholder } from "./infra/content/section-markdown";
import { readFactReferencesFromDatabase } from "./modules/facts/fact-references";
import { readFactSheetFromDatabase } from "./modules/facts/fact-sheet";
import { snapshotImageReader } from "./modules/writing/export-assets";
import {
  buildTechnicalDraftDocx,
  technicalDraftParagraphs,
} from "./draft-docx";

const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

/**
 * 正文引用了尚未核实的 AI 补全值时按事实列入问题清单（功能需求 §5.9）。
 * 只统计会进入本次导出的章节，待复核或未采用的章节按占位导出，不带事实取值。
 */
function unverifiedFactWarnings(
  db: DatabaseSync,
  chapters: DraftExportChapter[],
): DraftExportWarning[] {
  const exported = new Map(
    chapters
      .filter((chapter) => chapter.status === "ready")
      .map((chapter) => [chapter.id, chapter.title] as const),
  );
  if (exported.size === 0) return [];
  const references = readFactReferencesFromDatabase(db);
  return readFactSheetFromDatabase(db)
    .items.filter(factNeedsVerification)
    .map((item) => ({
      kind: "unverified_fact" as const,
      factId: item.id,
      label: item.label,
      chapters: (references[item.id] ?? [])
        .map(({ chapterId }) => exported.get(chapterId))
        .filter((title): title is string => title !== undefined),
    }))
    .filter((warning) => warning.chapters.length > 0);
}

function preflight(
  db: DatabaseSync,
  folder: string,
  style: DraftExportStyle | null,
): DraftExportReview {
  const assembled = assembleDraftSnapshot(db, folder, style);
  if (assembled.status !== "ready") return assembled;
  const { snapshot, figures, unavailable } = assembled;
  const { chapters } = snapshot;
  technicalDraftParagraphs(snapshot);
  const warnings: DraftExportWarning[] = [
    ...chapters.flatMap((chapter) => {
      if (chapter.status !== "ready") return [];
      const figurePlaceholders =
        chapter.paragraphs.filter(isFigurePlaceholder).length;
      return figurePlaceholders > 0
        ? [
            {
              kind: "figure_placeholder" as const,
              chapterId: chapter.id,
              title: chapter.title,
              figurePlaceholders,
            },
          ]
        : [];
    }),
    ...figures.flatMap(({ chapterId, title, assetIds }) => {
      const missing = assetIds.filter((id) => unavailable.has(id));
      return missing.length > 0
        ? [
            {
              kind: "figure_unavailable" as const,
              chapterId,
              title,
              figures: missing.length,
            },
          ]
        : [];
    }),
    ...unverifiedFactWarnings(db, chapters),
  ];
  return {
    status: "ready",
    reviewKey: digest(JSON.stringify(snapshot)),
    snapshot,
    warnings,
  };
}

/** 不传样式时按样式加入快照之前的内置版式导出。 */
export function previewDraftExport(
  folder: string,
  style: DraftExportStyle | null = null,
): DraftExportReview {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return preflight(db, folder, style);
  } finally {
    db.close();
  }
}

export function freezeDraftExport(
  folder: string,
  reviewKey: string,
  style: DraftExportStyle | null = null,
  mode: DraftExportMode = "draft",
): FrozenDraftExport {
  if (typeof reviewKey !== "string" || !/^[a-f0-9]{64}$/.test(reviewKey))
    throw new Error("导出预检无效，请重新预检。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const review = preflight(db, folder, style);
    if (review.status !== "ready" || review.reviewKey !== reviewKey)
      throw new Error("导出依据已变化或尚无可导出的正文，请重新预检。");
    // 警告并不都进入快照指纹，复用草稿快照时也要按本次事务的预检判断。
    if (mode === "final") {
      const blockers = finalExportBlockers(review);
      if (blockers.length)
        throw new Error("定稿不予导出：" + blockers.join("；") + "。");
    }
    const previous = db
      .prepare(
        "SELECT id, frozen_at FROM draft_export_snapshot WHERE review_key=?",
      )
      .get(reviewKey);
    if (previous) {
      db.exec("COMMIT");
      return {
        id: String(previous.id),
        frozenAt: String(previous.frozen_at),
        snapshot: review.snapshot,
      };
    }
    const id = randomUUID();
    const frozenAt = new Date().toISOString();
    db.prepare(
      "INSERT INTO draft_export_snapshot (id,review_key,snapshot_json,frozen_at) VALUES (?,?,?,?)",
    ).run(id, reviewKey, JSON.stringify(review.snapshot), frozenAt);
    db.exec("COMMIT");
    return { id, frozenAt, snapshot: review.snapshot };
  } finally {
    db.close();
  }
}

export function readFrozenDraftExport(
  folder: string,
  id: string,
): FrozenDraftExport | null {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    const row = db
      .prepare(
        "SELECT review_key,snapshot_json,frozen_at FROM draft_export_snapshot WHERE id=?",
      )
      .get(id);
    if (!row) return null;
    const json = String(row.snapshot_json);
    if (digest(json) !== row.review_key)
      throw new Error("导出快照校验失败，请勿使用该历史快照。");
    return {
      id,
      frozenAt: String(row.frozen_at),
      snapshot: JSON.parse(json) as TechnicalDraftSnapshot,
    };
  } finally {
    db.close();
  }
}

export function renderFrozenDraftExport(
  folder: string,
  id: string,
  options?: { publishing: boolean; mode?: DraftExportMode },
): Promise<Buffer> {
  const locked = readFrozenDraftExport(folder, id);
  if (!locked) throw new Error("未找到锁定的导出快照。");
  return buildTechnicalDraftDocx(
    locked.snapshot,
    snapshotImageReader(folder, locked.snapshot, options?.publishing),
    locked.snapshot.finalLayout ? options?.mode : "draft",
  );
}
