import { isDocumentCharacter } from "../../modules/analysis/document-text";
import { maxTableColumns, maxTableRows } from "./section-html-table";

type Table =
  | { ok: true; html: string; next: number }
  | { ok: false; line: number; message: string };

function cells(line: string | undefined): string[] {
  if (!line) return [];
  for (const char of line) {
    if (!isDocumentCharacter(char.codePointAt(0)!)) return [];
  }
  const text = line.trimEnd();
  if (!text?.startsWith("|") || !text.endsWith("|") || text.length < 2)
    return [];
  return text
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

/** Accept an explicit caption followed by a pipe table with a plain separator. */
export function readMarkdownTable(
  lines: string[],
  start: number,
  headerIndex: number,
  inline: (text: string) => string | null,
): Table {
  const fail = (index: number, message: string): Table => ({
    ok: false,
    line: Math.min(index + 1, lines.length),
    message,
  });
  const caption = inline(lines[start].slice("表：".length).trim());
  if (!caption)
    return fail(start, "表题须包含文字，且只使用受支持的行内格式。");

  const header = cells(lines[headerIndex]);
  if (!header.length || header.length > maxTableColumns)
    return fail(headerIndex, "表头须在两端使用竖线，且列数在 1 到 12 之间。");
  const headings = header.map(inline);
  if (headings.some((cell) => !cell))
    return fail(headerIndex, "列标题须包含文字，且只使用受支持的行内格式。");

  const divider = cells(lines[headerIndex + 1]);
  if (
    divider.length !== header.length ||
    divider.some((cell) => !/^-{3,}$/.test(cell))
  )
    return fail(headerIndex + 1, "每列分隔符须使用至少三个短横线。");

  let next = headerIndex + 2;
  const rows: string[] = [];
  while (next < lines.length && /[^ \t]/.test(lines[next])) {
    if (rows.length === maxTableRows)
      return fail(next, "表格最多支持 200 行数据。");
    const data = cells(lines[next]);
    if (data.length !== header.length)
      return fail(next, "数据行须与表头列数一致，表格后须留空行。");
    const content = data.map(inline);
    if (content.includes(null))
      return fail(next, "单元格包含不支持或未闭合的行内标记。");
    rows.push("<tr><td>" + content.join("</td><td>") + "</td></tr>");
    next++;
  }
  if (!rows.length) return fail(next, "表格至少包含一行数据。");

  const headerHtml = headings.map(
    (cell) => '<th scope="col">' + cell + "</th>",
  );
  return {
    ok: true,
    html:
      "<caption>" +
      caption +
      "</caption><thead><tr>" +
      headerHtml.join("") +
      "</tr></thead><tbody>" +
      rows.join("") +
      "</tbody>",
    next,
  };
}
