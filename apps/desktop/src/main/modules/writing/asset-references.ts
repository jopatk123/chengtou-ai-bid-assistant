import type { FigureSize } from "@chengtou/contracts";
import type { DatabaseSync } from "node:sqlite";
import { validateSectionHtml } from "../../infra/content/section-html";
import type { SectionFigure } from "../../infra/content/section-html-figure";

function candidateHtml(contentJson: string): string | null {
  const candidate = JSON.parse(contentJson) as { contentHtml?: unknown };
  return typeof candidate.contentHtml === "string"
    ? candidate.contentHtml
    : null;
}

/**
 * 当前正文：每节只看最新采用的正文，有手工编辑时取最新一版编辑；
 * 历史版本和未采用的候选不算。
 */
function* currentBodies(
  db: DatabaseSync,
): Generator<{ chapterId: string; html: string }> {
  const adoptions = db
    .prepare(
      `SELECT a.id, c.chapter_id, c.content_json FROM section_adoption a
       JOIN section_candidate c ON c.id = a.candidate_id
       WHERE a.sequence = (
         SELECT max(a2.sequence) FROM section_adoption a2
         JOIN section_candidate c2 ON c2.id = a2.candidate_id
         WHERE c2.chapter_id = c.chapter_id
       )`,
    )
    .all();
  const latestEdit = db.prepare(
    "SELECT content_html FROM section_body_edit WHERE adoption_id=? ORDER BY sequence DESC LIMIT 1",
  );
  for (const adoption of adoptions) {
    const edit = latestEdit.get(String(adoption.id)) as
      { content_html: unknown } | undefined;
    const html =
      typeof edit?.content_html === "string"
        ? edit.content_html
        : candidateHtml(String(adoption.content_json));
    if (html !== null) yield { chapterId: String(adoption.chapter_id), html };
  }
}

/** 当前正文里引用该资源的配图，按文档顺序给出。 */
function* referencingFigures(
  db: DatabaseSync,
  assetId: string,
  excludeChapterId?: string,
): Generator<SectionFigure> {
  for (const { chapterId, html } of currentBodies(db)) {
    // 正文里没有这个编号就不必解析：配图引用只出现在 `data-yb-asset-ref` 里。
    if (chapterId === excludeChapterId || !html.includes(assetId)) continue;
    const checked = validateSectionHtml(html);
    if (!checked.ok)
      throw new Error(`小节 ${chapterId} 的正文格式无效，无法核对资源引用。`);
    for (const block of checked.blocks)
      if (block.figure?.assetRef === assetId) yield block.figure;
  }
}

/** 当前正文里引用该资源的配图数（FR-WRT-17）。 */
export function countAssetReferences(
  db: DatabaseSync,
  assetId: string,
  excludeChapterId?: string,
): number {
  return Array.from(referencingFigures(db, assetId, excludeChapterId)).length;
}

/**
 * 当前正文里引用该资源的配图的版式比例，生成图片时按它请求图像模型；
 * 多处引用时取文档顺序里的第一处，资源没被引用时返回 `null`。
 */
export function readAssetFigureSize(
  db: DatabaseSync,
  assetId: string,
): FigureSize | null {
  for (const figure of referencingFigures(db, assetId)) return figure.size;
  return null;
}
