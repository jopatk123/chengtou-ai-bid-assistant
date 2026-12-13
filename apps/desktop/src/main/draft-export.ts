import { archiveBusinessImages } from "./modules/business/full-book-images";
import { listConfirmedRuleTables } from "./modules/business/business-rule-tables";
import {
  assembleDraftSnapshot,
  draftFigures,
  readDraftChapters,
} from "./draft-snapshot";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  factNeedsVerification,
  pendingMarker,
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
import type { readOutlineSelectionFromDatabase } from "./outline-confirmation";
import type { readServicePeriodFromDatabase } from "./project-facts";
import { readProjectAssetFromDatabase } from "./modules/writing/assets";
import {
  readExportAsset,
  snapshotImageReader,
} from "./modules/writing/export-assets";
import {
  buildTechnicalDraftDocx,
  technicalDraftParagraphs,
} from "./draft-docx";
import {
  fullBookInputs,
  businessWarnings,
  renderFullBook,
} from "./modules/business/full-book-snapshot";
import { missingRulePageTargets } from "./modules/business/rule-table-word-ml";
import { staleOwners } from "./modules/dependencies/dependency";
import { hasTable } from "./infra/db/table-columns";

const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

/**
 * 正文引用未核实的 AI 补全值或本身含待处理标记的事实时按事实列入问题清单（功能需求 §5.9）。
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
    .items.filter(
      (item) =>
        factNeedsVerification(item) || pendingMarker.test(item.value ?? ""),
    )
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
  Object.assign(snapshot, fullBookInputs(db, folder));
  const { chapters } = snapshot;
  technicalDraftParagraphs(snapshot, undefined, undefined, snapshot.ruleTables);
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
    ...ruleTableWarnings(db, chapters),
    ...(snapshot.workMode === "full"
      ? businessWarnings(snapshot.business)
      : []),
  ];
  return {
    status: "ready",
    reviewKey: digest(JSON.stringify(snapshot)),
    snapshot,
    warnings,
  };
}

/** 完整投标 / 独立商务标：规则表未确认、待复核或页码目标缺失时列入问题清单。 */
function ruleTableWarnings(
  db: DatabaseSync,
  chapters: DraftExportChapter[],
): DraftExportWarning[] {
  const mode = String(
    db.prepare("SELECT mode FROM project LIMIT 1").get()?.mode ?? "technical",
  );
  if (mode === "technical" || !hasTable(db, "rule_table")) return [];
  const rows = db.prepare("SELECT id, status FROM rule_table").all() as {
    id: string;
    status: string;
  }[];
  const warnings: DraftExportWarning[] = [];
  if (!rows.length) {
    warnings.push({
      kind: "rule_table",
      message: "尚未编制规则表（评分索引 / 偏离表）。",
    });
    return warnings;
  }
  const stale = new Set(staleOwners(db, "rule_table"));
  if (rows.some((row) => row.status !== "confirmed" || stale.has(row.id)))
    warnings.push({
      kind: "rule_table",
      message: "规则表尚未全部确认，或上游变化后仍待复核。",
    });
  const confirmed = listConfirmedRuleTables(db);
  for (const table of confirmed) {
    for (const [index, row] of table.result.rows.entries()) {
      if (
        Object.values(row).some(
          (value) => typeof value === "string" && pendingMarker.test(value),
        )
      )
        warnings.push({
          kind: "rule_table",
          message: `${table.tableKey === "score_index" ? "评分索引表" : "偏离表"}第 ${index + 1} 行仍有待填写或待复核标记。`,
        });
    }
  }
  const chapterIds = new Set(chapters.map((c) => c.id));
  for (const message of missingRulePageTargets(confirmed, chapterIds))
    warnings.push({ kind: "rule_table", message });
  return warnings;
}

/** 当前项目版本是否已成功导出。模板选择和磁盘上的成品状态由导出页单独展示。 */
export function readExportProgress(
  db: DatabaseSync,
  folder: string,
  projectName: string,
  outline: ReturnType<typeof readOutlineSelectionFromDatabase>,
  period: ReturnType<typeof readServicePeriodFromDatabase>,
) {
  if (!db.prepare("SELECT 1 FROM draft_export_file LIMIT 1").get())
    return "not_started";
  if (
    !outline.confirmation ||
    outline.needsReview ||
    !period.confirmation ||
    period.needsReview
  )
    return "stale";
  const chapters = readDraftChapters(db, outline, period);
  const chapterJson = JSON.stringify(chapters);
  const inputs = fullBookInputs(db, folder);
  // 旧版重导可能最后完成。按快照查成功记录，命中当前版本即停止，不受展示条数限制。
  const published = db.prepare(
    `SELECT s.review_key, s.snapshot_json FROM draft_export_snapshot s
     WHERE EXISTS (SELECT 1 FROM draft_export_file f WHERE f.snapshot_id=s.id)
     ORDER BY s.sequence DESC`,
  );
  for (const row of published.iterate()) {
    const json = String(row.snapshot_json);
    if (digest(json) !== row.review_key) continue;
    const saved = JSON.parse(json) as TechnicalDraftSnapshot;
    if (
      saved.workMode === inputs.workMode &&
      JSON.stringify(saved.business) === JSON.stringify(inputs.business) &&
      JSON.stringify(saved.ruleTables) === JSON.stringify(inputs.ruleTables) &&
      saved.projectName === projectName &&
      saved.outlineConfirmationId === outline.confirmation.id &&
      saved.factConfirmationId === period.confirmation.id &&
      JSON.stringify(saved.chapters) === chapterJson &&
      sameExportAssets(db, folder, saved)
    )
      return "completed";
  }
  return "stale";
}

function sameExportAssets(
  db: DatabaseSync,
  folder: string,
  saved: TechnicalDraftSnapshot,
) {
  // 项目列表只比对已嵌入资源的登记版本。原先缺图时，确认新资源确实能嵌入。
  const locked = new Map(saved.assets?.map((asset) => [asset.id, asset]));
  const ids = draftFigures(saved.chapters).flatMap(({ assetIds }) => assetIds);
  for (const id of new Set(ids)) {
    const asset = readProjectAssetFromDatabase(db, id);
    const previous = locked.get(id);
    if (previous) {
      if (
        asset?.status !== "ready" ||
        asset.sha256 !== previous.sha256 ||
        asset.filePath !== previous.filePath
      )
        return false;
    } else if (
      asset?.status === "ready" &&
      asset.filePath &&
      asset.sha256 &&
      readExportAsset(folder, {
        id,
        filePath: asset.filePath,
        sha256: asset.sha256,
      })
    )
      return false;
  }
  return true;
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
    archiveBusinessImages(folder, review.snapshot.business);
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
  const technical = buildTechnicalDraftDocx(
    locked.snapshot,
    snapshotImageReader(folder, locked.snapshot, options?.publishing),
    locked.snapshot.finalLayout ? options?.mode : "draft",
    locked.snapshot.ruleTables,
  );
  if (locked.snapshot.workMode !== "full") return technical;
  return technical.then((bytes) =>
    renderFullBook(
      folder,
      bytes,
      locked.snapshot.business,
      options?.mode === "final",
    ),
  );
}
