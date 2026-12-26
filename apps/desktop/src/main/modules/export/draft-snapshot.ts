import {
  draftChapterNeedsAttention,
  legacyChapterNeedsAttention,
  colonMarkerNeedsAttention,
} from "@chengtou/contracts";
import type { DatabaseSync } from "node:sqlite";
import type {
  DraftExportChapter,
  DraftExportStyle,
  TechnicalDraftSnapshot,
} from "@chengtou/contracts";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import { assertUniqueBlockIds } from "../../infra/content/section-html-assembly";
import { validateSectionHtml } from "../../infra/content/section-html";
import { lockExportAssets } from "../writing/export-assets";
import { readOutlineSelectionFromDatabase } from "../outline/outline-confirmation";
import { tenderKindFromDatabase } from "../analysis/tender-kind";
import { readServicePeriodFromDatabase } from "../facts/project-facts";
import {
  pendingCriticalResponse,
  responseReviewProblem,
} from "../writing/response-review";
import { readSectionDraftFromDatabase } from "../writing/section-draft";

/** 正文里已绑定资源的配图引用的资源编号，按配图出现顺序。 */
function figureAssetIds(html: string): string[] {
  const checked = validateSectionHtml(html);
  if (!checked.ok) throw new Error("正文格式无效，无法读取配图引用。");
  return checked.blocks.flatMap((block) => block.figure?.assetRef ?? []);
}

/** 进度判断与正式预检共用章节选择规则，避免重复实现待复核和占位语义。 */
export function readDraftChapters(
  db: DatabaseSync,
  outline: ReturnType<typeof readOutlineSelectionFromDatabase>,
  period: ReturnType<typeof readServicePeriodFromDatabase>,
  chapterId?: string,
) {
  const tree = readWritingOutlineFromDatabase(db, outline);
  const single = chapterId !== undefined;
  const nodes = single
    ? tree.filter((node) => node.isLeaf && node.id === chapterId)
    : tree;
  const hierarchical = single || tree.some(({ depth }) => depth > 1);
  const chapters = nodes.map(
    ({ id, title, isLeaf, needsReview, depth, number }): DraftExportChapter => {
      const heading = { id, title, ...(hierarchical && { depth, number }) };
      if (!isLeaf) return { ...heading, status: "container" };
      if (needsReview && !single) return { ...heading, status: "stale" };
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
      const responseProblem =
        (body.origin === "manual" && candidate.origin === "text_model"
          ? responseReviewProblem(candidate.contentHtml, body.blocks ?? [])
          : undefined) ?? pendingCriticalResponse(body.blocks ?? []);
      return {
        ...heading,
        status: "ready",
        adoptedId: section.adopted.id,
        ...(body.origin === "manual" ? { bodyVersionId: body.id } : {}),
        ...(responseProblem && { responseProblem }),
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
  if (
    single ||
    !outline.confirmation ||
    db.prepare("SELECT mode FROM project LIMIT 1").get()?.mode !== "full"
  )
    return chapters;
  // 已确认商务模板承担的同名章节不应再生成一份空技术正文。缺模板或已有正文时仍保留。
  const titles = new Set(
    db
      .prepare(
        `SELECT title FROM template_chapter
      WHERE template_id=(SELECT id FROM template ORDER BY version DESC LIMIT 1)
      AND template_id IN (SELECT id FROM template WHERE status='confirmed')
      GROUP BY title HAVING count(*)=1`,
      )
      .all()
      .map((row) => String(row.title)),
  );
  const covered = new Set(
    outline.confirmation.snapshot.chapters
      .filter(
        (c) =>
          (c.contentMode === "template" || c.contentMode === "rule") &&
          titles.has(c.title),
      )
      .map((c) => c.id),
  );
  if (!covered.size) return chapters;
  let number = 0;
  return chapters
    .filter((c) => c.status !== "missing" || !covered.has(c.id))
    .map((c) => {
      if (!c.number) return c;
      if (c.depth === 1) number++;
      return { ...c, number: c.number.replace(/^\d+/, String(number)) };
    });
}

export function draftFigures(chapters: DraftExportChapter[]) {
  return chapters.flatMap((chapter) =>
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
}

/** 在同一读事务内组装全文或指定叶子。单节预览保留原编号，省略目录页。 */
export function assembleDraftSnapshot(
  db: DatabaseSync,
  folder: string,
  style: DraftExportStyle | null,
  chapterId?: string,
) {
  const outline = readOutlineSelectionFromDatabase(db);
  if (!outline.confirmation || outline.needsReview)
    return { status: "outline_required" } as const;
  const period = readServicePeriodFromDatabase(db);
  if (!period.confirmation || period.needsReview)
    return { status: "fact_required" } as const;
  const single = chapterId !== undefined;
  const chapters = readDraftChapters(db, outline, period, chapterId);
  if (!single && !chapters.some(({ status }) => status === "ready"))
    return { status: "no_current_body", chapters } as const;
  const figures = draftFigures(chapters);
  const locked = lockExportAssets(
    folder,
    db,
    figures.flatMap(({ assetIds }) => assetIds),
  );
  const snapshot: TechnicalDraftSnapshot = {
    format: "technical-draft-v1",
    headingLayout: "single-number-v2",
    ...(chapters.some(
      (c) => draftChapterNeedsAttention(c) && !legacyChapterNeedsAttention(c),
    ) && { countUnverified: true as const }),
    ...(chapters.some(
      (c) => draftChapterNeedsAttention(c) && !colonMarkerNeedsAttention(c),
    ) && { countFreeformMarkers: true as const }),
    // 样式连同配置一起进入快照和预检指纹：换样式或改模板都要求重新确认导出依据。
    ...(style && { style, styleLayout: "template-v4" as const }),
    projectName: String(
      db.prepare("SELECT name FROM project").get()?.name ?? "",
    ),
    scopeVersion: outline.confirmation.snapshot.scopeVersion,
    outlineConfirmationId: outline.confirmation.id,
    factConfirmationId: period.confirmation.id,
    tenderKind: tenderKindFromDatabase(db),
    chapters,
    assets: locked.assets,
    // 旧版桌面保存遗漏了媒体部件，带图草稿重新预检时须分配新快照，保留旧文件。
    ...(locked.assets.length && { imageLayout: "inline-v1" as const }),
    // 目录页、章节书签和页码引用域随本次导出写入；页码由目标办公软件更新域得到。
    ...(!single && {
      toc: "front-matter-v1" as const,
      finalLayout: "technical-v1" as const,
    }),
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
  return {
    status: "ready",
    snapshot,
    figures,
    unavailable: locked.unavailable,
  } as const;
}
