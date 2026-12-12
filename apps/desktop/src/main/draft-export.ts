import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  factNeedsVerification,
  type DraftExportChapter,
  type DraftExportReview,
  type DraftExportStyle,
  type DraftExportWarning,
  type FrozenDraftExport,
  type TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import { readWritingOutlineFromDatabase } from "./modules/outline/writing-outline";
import { assertUniqueBlockIds } from "./infra/content/section-html-assembly";
import { validateSectionHtml } from "./infra/content/section-html";
import { isFigurePlaceholder } from "./infra/content/section-markdown";
import { readFactReferencesFromDatabase } from "./modules/facts/fact-references";
import { readFactSheetFromDatabase } from "./modules/facts/fact-sheet";
import {
  lockExportAssets,
  snapshotImageReader,
} from "./modules/writing/export-assets";
import { readOutlineSelectionFromDatabase } from "./outline-confirmation";
import { readServicePeriodFromDatabase } from "./project-facts";
import { readSectionDraftFromDatabase } from "./section-draft";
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

/** 正文里已绑定资源的配图引用的资源编号，按配图出现顺序。 */
function figureAssetIds(html: string): string[] {
  const checked = validateSectionHtml(html);
  if (!checked.ok) throw new Error("正文格式无效，无法读取配图引用。");
  return checked.blocks.flatMap((block) => block.figure?.assetRef ?? []);
}

function preflight(
  db: DatabaseSync,
  folder: string,
  style: DraftExportStyle | null,
): DraftExportReview {
  const outline = readOutlineSelectionFromDatabase(db);
  if (!outline.confirmation || outline.needsReview)
    return { status: "outline_required" };
  const period = readServicePeriodFromDatabase(db, outline);
  if (!period.confirmation || period.needsReview)
    return { status: "fact_required" };
  const tree = readWritingOutlineFromDatabase(db, outline);
  const hierarchical = tree.some(({ depth }) => depth > 1);
  const chapters = tree.map(
    ({ id, title, isLeaf, needsReview, depth, number }): DraftExportChapter => {
      const heading = { id, title, ...(hierarchical && { depth, number }) };
      if (!isLeaf) return { ...heading, status: "container" };
      if (needsReview) return { ...heading, status: "stale" };
      const section = readSectionDraftFromDatabase(
        db,
        id,
        outline,
        period,
        tree,
      );
      if (!section.adopted) return { ...heading, status: "missing" };
      if (section.adoptedNeedsReview) return { ...heading, status: "stale" };
      const { body, candidate } = section.adopted;
      return {
        ...heading,
        status: "ready",
        adoptedId: section.adopted.id,
        ...(body.origin === "manual" ? { bodyVersionId: body.id } : {}),
        paragraphs: body.paragraphs,
        source: candidate.source,
        ...(body.contentHtml !== undefined && {
          contentHtml: body.contentHtml,
        }),
        ...(candidate.origin === "text_model" && {
          sourceLabels: [
            ...new Set(candidate.citations.map(({ source }) => source.label)),
          ],
        }),
      };
    },
  );
  if (!chapters.some(({ status }) => status === "ready"))
    return { status: "no_current_body", chapters };
  const figures = chapters.flatMap((chapter) =>
    chapter.status === "ready" && chapter.contentHtml !== undefined
      ? [
          {
            chapterId: chapter.id,
            title: chapter.title,
            assetIds: figureAssetIds(chapter.contentHtml),
          },
        ]
      : [],
  );
  const locked = lockExportAssets(
    folder,
    db,
    figures.flatMap(({ assetIds }) => assetIds),
  );
  const snapshot: TechnicalDraftSnapshot = {
    format: "technical-draft-v1",
    // 样式连同配置一起进入快照和预检指纹：换样式或改模板都要求重新确认导出依据。
    ...(style && { style, styleLayout: "template-v3" as const }),
    projectName: String(
      db.prepare("SELECT name FROM project").get()?.name ?? "",
    ),
    scopeVersion: outline.confirmation.snapshot.scopeVersion,
    outlineConfirmationId: outline.confirmation.id,
    factConfirmationId: period.confirmation.id,
    chapters,
    assets: locked.assets,
    // 旧版桌面保存遗漏了媒体部件，带图草稿重新预检时须分配新快照，保留旧文件。
    ...(locked.assets.length && { imageLayout: "inline-v1" as const }),
    // 目录页、章节书签和页码引用域随本次导出写入；页码由目标办公软件更新域得到。
    toc: "front-matter-v1" as const,
  };
  // Validate paragraph text and cross-section block ids before offering a lockable preview.
  assertUniqueBlockIds(
    chapters.flatMap((chapter) =>
      chapter.status === "ready" && chapter.contentHtml !== undefined
        ? [
            {
              id: chapter.id,
              title: chapter.title,
              html: chapter.contentHtml,
            },
          ]
        : [],
    ),
  );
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
      const unavailable = assetIds.filter((id) => locked.unavailable.has(id));
      return unavailable.length > 0
        ? [
            {
              kind: "figure_unavailable" as const,
              chapterId,
              title,
              figures: unavailable.length,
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
): FrozenDraftExport {
  if (typeof reviewKey !== "string" || !/^[a-f0-9]{64}$/.test(reviewKey))
    throw new Error("导出预检无效，请重新预检。");
  const db = new DatabaseSync(join(folder, "project.db"));
  try {
    db.exec("PRAGMA busy_timeout=5000; BEGIN IMMEDIATE");
    const review = preflight(db, folder, style);
    if (review.status !== "ready" || review.reviewKey !== reviewKey)
      throw new Error("导出依据已变化或尚无可导出的正文，请重新预检。");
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
  options?: { publishing: boolean },
): Promise<Buffer> {
  const locked = readFrozenDraftExport(folder, id);
  if (!locked) throw new Error("未找到锁定的导出快照。");
  return buildTechnicalDraftDocx(
    locked.snapshot,
    snapshotImageReader(folder, locked.snapshot, options?.publishing),
  );
}
