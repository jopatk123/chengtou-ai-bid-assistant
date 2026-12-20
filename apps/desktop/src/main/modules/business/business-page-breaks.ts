import { documentBlockRanges } from "./business-fill-docx";

// 独占一段的分页符被挤到下一页时会多出整张空页。把分页属性放在后面的正文上。
export function attachPageBreaks(body: string) {
  const start = "<w:body>";
  const xml = start + body + "</w:body>";
  const ranges = documentBlockRanges(xml);
  const part = (i: number) => xml.slice(ranges[i].start, ranges[i].end);
  const empty = (p: string) =>
    /^<w:p\b[^>]*>(?:<w:pPr>[\s\S]*?<\/w:pPr>)?<\/w:p>$/u.test(p) &&
    !/<w:(?:sectPr|pageBreakBefore|r|t|bookmarkStart|drawing|br)\b/u.test(p);
  let cursor = start.length,
    out = "";
  for (let i = 0; i < ranges.length; i++) {
    const p = part(i);
    if (
      ranges[i].kind !== "paragraph" ||
      !/^<w:p\b[^>]*>(?:<w:pPr>.*?<\/w:pPr>)?<w:r>(?:<w:rPr>.*?<\/w:rPr>)?<w:br w:type="page"\/><\/w:r><\/w:p>$/u.test(
        p,
      ) ||
      /<w:(?:drawing|t|sectPr|bookmarkStart|fldChar)\b/u.test(p)
    )
      continue;
    let j = i + 1;
    while (j < ranges.length && empty(part(j))) j++;
    if (ranges[j]?.kind !== "paragraph") continue;
    const next = part(j);
    if (
      !next.includes("<w:pPr>") ||
      !/<w:t\b/u.test(next) ||
      /<w:(?:pageBreakBefore|br)\b/u.test(next)
    )
      continue;
    let first = i;
    while (
      first > 0 &&
      ranges[first - 1].start >= cursor &&
      empty(part(first - 1))
    )
      first--;
    if (
      xml.slice(ranges[first].start, ranges[j].start).replace(/\s/gu, "") !==
      ranges
        .slice(first, j)
        .map((_, k) => part(first + k))
        .join("")
        .replace(/\s/gu, "")
    )
      continue;
    out +=
      xml.slice(cursor, ranges[first].start) +
      next.replace(
        /<w:pPr>(?:<w:pStyle\b[^>]*\/>)?/u,
        "$&<w:pageBreakBefore/>",
      );
    cursor = ranges[j].end;
    i = j;
  }
  return out + xml.slice(cursor, -"</w:body>".length);
}
