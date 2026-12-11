import type { DatabaseSync } from "node:sqlite";
import { validateSectionHtml } from "../../infra/content/section-html";

function candidateHtml(contentJson: string): string | null {
  const candidate = JSON.parse(contentJson) as { contentHtml?: unknown };
  return typeof candidate.contentHtml === "string"
    ? candidate.contentHtml
    : null;
}

/**
 * 当前正文里引用该资源的配图数（FR-WRT-17）：每节只看最新采用的正文，
 * 有手工编辑时取最新一版编辑；历史版本和未采用的候选不算。
 */
export function countAssetReferences(
  db: DatabaseSync,
  assetId: string,
): number {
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
  let references = 0;
  for (const adoption of adoptions) {
    const edit = latestEdit.get(String(adoption.id)) as
      { content_html: unknown } | undefined;
    const html =
      typeof edit?.content_html === "string"
        ? edit.content_html
        : candidateHtml(String(adoption.content_json));
    if (html === null) continue;
    // 正文里没有这个编号就不必解析：配图引用只出现在 `data-yb-asset-ref` 里。
    if (!html.includes(assetId)) continue;
    const checked = validateSectionHtml(html);
    if (!checked.ok)
      throw new Error(
        `小节 ${String(adoption.chapter_id)} 的正文格式无效，无法核对资源引用。`,
      );
    references += checked.blocks.filter(
      (block) => block.figure?.assetRef === assetId,
    ).length;
  }
  return references;
}
