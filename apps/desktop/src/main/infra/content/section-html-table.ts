type Inline =
  { ok: true; end: number } | { ok: false; offset: number; reason: "inline" };

type TableResult =
  | { ok: true; end: number; columns: number; rows: number }
  | { ok: false; offset: number; reason: "structure" | "inline" };

export const maxTableColumns = 12;
export const maxTableRows = 200;
const space = /[ \t\r\n]*/y;
const columnHeader = /<th[ \t]+scope[ \t]*=[ \t]*(["'])col\1[ \t]*>/y;

/** First supported shape: a caption, one header row and a rectangular text body. */
export function readSectionTable(
  input: string,
  start: number,
  readInline: (start: number, endTag: string) => Inline,
): TableResult {
  let offset = start;
  const at = (str: string) => input.startsWith(str, offset);
  function whitespace() {
    space.lastIndex = offset;
    offset += space.exec(input)![0].length;
  }
  function take(tag: string) {
    whitespace();
    if (!at(tag)) return false;
    offset += tag.length;
    return true;
  }
  const structure = (): TableResult => ({
    ok: false,
    offset,
    reason: "structure",
  });
  function readText(endTag: string) {
    const result = readInline(offset, endTag);
    if (result.ok) offset = result.end;
    return result;
  }

  if (!take("<caption>")) return structure();
  const caption = readText("caption");
  if (!caption.ok) return caption;
  if (!take("<thead>") || !take("<tr>")) return structure();
  whitespace();
  let columns = 0;
  while (!at("</tr>")) {
    columnHeader.lastIndex = offset;
    const header = columnHeader.exec(input);
    if (!header || columns === maxTableColumns) return structure();
    offset += header[0].length;
    const cell = readText("th");
    if (!cell.ok) return cell;
    columns++;
    whitespace();
  }
  if (!columns || !take("</tr>") || !take("</thead>") || !take("<tbody>"))
    return structure();
  whitespace();
  let rows = 0;
  while (!at("</tbody>")) {
    if (rows === maxTableRows || !take("<tr>")) return structure();
    for (let column = 0; column < columns; column++) {
      if (!take("<td>")) return structure();
      const cell = readText("td");
      if (!cell.ok) return cell;
    }
    if (!take("</tr>")) return structure();
    rows++;
    whitespace();
  }
  if (!rows || !take("</tbody>") || !take("</table>")) return structure();
  return { ok: true, end: offset, columns, rows };
}
