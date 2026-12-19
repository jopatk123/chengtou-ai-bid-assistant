import type {
  DraftExportChapter,
  BusinessDraftSnapshot,
} from "@chengtou/contracts";
import { sectionPreviewBlocks } from "../../infra/content/section-html-blocks";
import { documentBlockRanges } from "./business-fill-docx";
import { descendants, parseXml } from "../../infra/openxml/xml-node";

const header = [
  "采购包",
  "品目号",
  "技术和服务要求",
  "投标响应",
  "是否偏离及说明",
];

function responseTables(doc: string) {
  const root = /<w:document\b[^>]*>/.exec(doc)?.[0];
  if (!root) return [];
  return documentBlockRanges(doc).flatMap((range) => {
    if (range.kind !== "table") return [];
    const xml = doc.slice(range.start, range.end);
    if (
      !xml.includes("投标响应") ||
      /<w:(?:drawing|pict|object|bookmarkStart|bookmarkEnd|fldChar|fldSimple|sdt|hyperlink|ins|del|commentRangeStart|altChunk)\b/.test(
        xml,
      )
    )
      return [];
    const tables = descendants(parseXml(root + xml + "</w:document>"), "w:tbl");
    if (tables.length !== 1) return [];
    const [titles, ...rows] = descendants(tables[0], "w:tr").map((row) =>
      descendants(row, "w:tc").map((cell) =>
        descendants(cell, "w:t")
          .map((t) => t.text)
          .join("")
          .replace(/\s/g, ""),
      ),
    );
    if (
      !titles ||
      titles.length !== header.length ||
      !header.every((name, i) => titles[i] === name) ||
      !rows.length ||
      rows.some((r) => r.length !== header.length)
    )
      return [];
    return [{ range, rows }];
  });
}

// 仅替换可唯一对应的空白样表。保留签署段和说明，独立商务底稿不变。
export function referenceTechnicalResponse(tech: string, biz: string) {
  if (!tech.includes("评审项") || !biz.includes("投标响应")) return biz;
  const source = responseTables(tech);
  if (
    source.length !== 1 ||
    !source[0].rows.every((row) => /^【[★▲]?评审项\d+】/u.test(row[2]))
  )
    return biz;
  const forms = responseTables(biz);
  if (forms.length !== 1) return biz;
  const { range, rows } = forms[0];
  if (
    !rows.every(
      ([lot, item, ...values]) =>
        ["", "*", "…"].includes(lot) &&
        ["", "*-1", "…"].includes(item) &&
        values.every((v) => !v),
    )
  )
    return biz;
  return (
    biz.slice(0, range.start) +
    "<w:p><w:r><w:t>详见本册技术部分《技术和服务要求响应表》。</w:t></w:r></w:p>" +
    biz.slice(range.end)
  );
}

// 合册会把空样表替换为技术正文引用，不能再要求逐格填写同一张样表。
export function coveredTemplateFields(
  fields: BusinessDraftSnapshot["fields"],
  chapters: DraftExportChapter[],
) {
  const forms = fields.filter((f) =>
    String(f.context).startsWith(header.join(" | ") + " · "),
  );
  if (
    !forms.length ||
    forms.some(
      (f) =>
        f.value_json ||
        f.status === "na" ||
        f.status === "stale" ||
        f.chapter_id !== forms[0].chapter_id,
    )
  )
    return fields;
  const tables = chapters
    .flatMap((c) =>
      c.status === "ready" && c.contentHtml?.includes("技术和服务要求")
        ? sectionPreviewBlocks(c.contentHtml)
        : [],
    )
    .filter(
      (b) => b.kind === "table" && b.headings.join("|") === header.join("|"),
    );
  const [table] = tables;
  if (
    tables.length !== 1 ||
    table.kind !== "table" ||
    !table.rows.length ||
    !table.rows.every((r) => /^【[★▲]?评审项\d+】/u.test(r[2]))
  )
    return fields;
  return fields.map((f) =>
    forms.includes(f) ? { ...f, covered_by_response: 1, required: 0 } : f,
  );
}
