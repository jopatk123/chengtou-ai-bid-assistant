import { pendingMarker, type SectionBodyBlock } from "@chengtou/contracts";
import { sectionPreviewBlocks } from "../../infra/content/section-html-blocks";

/** 手工校订可修改响应和偏离结论。核对采用时的条款，避免删行后反而通过定稿。 */
export function responseReviewProblem(
  originalHtml: string,
  blocks: SectionBodyBlock[],
) {
  if (
    !originalHtml.includes("技术和服务要求") ||
    !originalHtml.includes("评审项")
  )
    return;
  const original = sectionPreviewBlocks(originalHtml).find(
    (block) =>
      block.kind === "table" &&
      block.headings.includes("技术和服务要求") &&
      block.headings.includes("投标响应"),
  );
  if (original?.kind !== "table") return;
  const index = original.headings.indexOf("技术和服务要求");
  if (
    !original.rows.every((row) =>
      /^【[★▲]?评审项\d+】/u.test(row[index].replace(/\s+/gu, "")),
    )
  )
    return;
  const tables = blocks.filter(
    (block) =>
      block.kind === "table" &&
      JSON.stringify(block.headings) === JSON.stringify(original.headings),
  );
  if (tables.length !== 1 || tables[0].kind !== "table")
    return "请保留逐项响应表和原表头。";
  const rows = tables[0].rows;
  if (rows.length !== original.rows.length)
    return `应有 ${original.rows.length} 项技术要求，当前有 ${rows.length} 项。`;
  for (const [i, row] of rows.entries()) {
    if (row[index] !== original.rows[i][index])
      return `响应表第 ${i + 1} 项与采用时的原文或顺序不符。`;
    const blank = row.findIndex((value) => !value.trim());
    if (blank !== -1)
      return `响应表第 ${i + 1} 项的「${original.headings[blank]}」为空。`;
  }
}

// 将关键项从大量普通占位提示中单列。仅按原文提示要求，不推断附件是否已提供。
export function pendingCriticalResponse(blocks: SectionBodyBlock[]) {
  const problems: string[] = [];
  for (const block of blocks) {
    if (block.kind !== "table") continue;
    const requirement = block.headings.indexOf("技术和服务要求");
    const answer = block.headings.indexOf("投标响应");
    if (requirement < 0 || answer < 0) continue;
    for (const row of block.rows) {
      const text = row[requirement]?.replace(/\s/g, "") ?? "";
      const mark = /^【★评审项\d+】/u.exec(text);
      if (!mark || (row[answer]?.trim() && !pendingMarker.test(row[answer])))
        continue;
      problems.push(
        mark[0] +
          "投标响应尚未完成。" +
          (/须.{0,20}提供专项承诺函/u.test(text)
            ? "请核对原文要求的专项承诺函。"
            : "请优先核对该项要求。"),
      );
    }
  }
  return problems.length ? problems.join(" ") : undefined;
}
