import type { RuleTable } from "@chengtou/contracts";
import { wordField, wordParagraph, wordRun } from "../export/draft-word-ml";

const PAGE_REF_CACHED = "待按 F9 更新";

function cellXml(runs: string, width: number): string {
  return (
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>` +
    `<w:p><w:pPr><w:pStyle w:val="TableText"/></w:pPr>${runs}</w:p></w:tc>`
  );
}

function textCell(value: string, width: number): string {
  return cellXml(wordRun(value), width);
}
/**
 * 把已确认的规则表写成 Word 表格；页码列写 PAGEREF 域（路线 A）。
 * `bookmarks` 为章节 ID → 书签名；缺书签时写占位文字，不写坏域。
 */
export function ruleTableWordXml(
  table: RuleTable,
  bookmarks: ReadonlyMap<string, string>,
): string {
  const title = table.tableKey === "score_index" ? "评分索引表" : "偏离表";
  const blocks = [wordParagraph(wordRun(title), "Heading2")];

  if (table.result.key === "score_index") {
    const widths = [2400, 800, 2400, 1200, 2800];
    const header = ["评分项", "分值", "对应章节", "页码", "响应位置"];
    const rows = [
      `<w:tr>${header.map((h, i) => textCell(h, widths[i])).join("")}</w:tr>`,
    ];
    for (const row of table.result.rows) {
      const pageRuns =
        row.page && bookmarks.get(row.page.chapterId)
          ? wordField(
              `PAGEREF ${bookmarks.get(row.page.chapterId)}`,
              PAGE_REF_CACHED,
            )
          : wordRun(row.page ? "【待填写：缺章节书签】" : "—");
      rows.push(
        "<w:tr>" +
          textCell(row.scoreName, widths[0]) +
          textCell(String(row.points), widths[1]) +
          textCell(row.chapterTitle ?? "—", widths[2]) +
          cellXml(pageRuns, widths[3]) +
          textCell(row.summary ?? "—", widths[4]) +
          "</w:tr>",
      );
    }
    blocks.push(
      `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>${rows.join("")}</w:tbl>`,
    );
  } else {
    const widths = [3200, 3200, 1600, 1600];
    const header = ["要求", "响应", "结论", "说明"];
    const rows = [
      `<w:tr>${header.map((h, i) => textCell(h, widths[i])).join("")}</w:tr>`,
    ];
    for (const row of table.result.rows) {
      rows.push(
        "<w:tr>" +
          textCell(row.requirement, widths[0]) +
          textCell(row.response ?? "—", widths[1]) +
          textCell(row.conclusion, widths[2]) +
          textCell(row.note ?? "—", widths[3]) +
          "</w:tr>",
      );
    }
    blocks.push(
      `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr>${rows.join("")}</w:tbl>`,
    );
  }
  return blocks.join("");
}

/** 校验规则表页码引用目标是否都在拟导出章节内。 */
export function missingRulePageTargets(
  tables: readonly RuleTable[],
  chapterIds: ReadonlySet<string>,
): string[] {
  const missing: string[] = [];
  for (const table of tables) {
    if (table.result.key !== "score_index") continue;
    for (const row of table.result.rows) {
      if (!row.page || !chapterIds.has(row.page.chapterId))
        missing.push(`评分项「${row.scoreName}」引用的章节不在本次导出范围。`);
    }
  }
  return missing;
}
