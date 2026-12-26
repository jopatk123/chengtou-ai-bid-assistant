import { assertDocumentText } from "../analysis/document-text";

/** WordprocessingML 各部件用到的命名空间。 */
export const wordNamespaces = {
  w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  wp: "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  pic: "http://schemas.openxmlformats.org/drawingml/2006/picture",
} as const;

type Style =
  | "DraftTitle"
  | "TocTitle"
  | "Heading1"
  | "Heading2"
  | "Heading3"
  | "TableText"
  | "Normal"
  | "DraftNote"
  | "FigureCaption";

/** WordML 文本节点与属性值只需转义这五个字符；不解释标记。 */
export function escapeWordText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function wordRun(value: string, properties = ""): string {
  assertDocumentText(value);
  const text = escapeWordText(value);
  const parts = text
    .split(/\r\n|\r|\n/)
    .map((line) => `<w:t xml:space="preserve">${line}</w:t>`)
    .join("<w:br/>");
  return `<w:r>${properties ? "<w:rPr>" + properties + "</w:rPr>" : ""}${parts}</w:r>`;
}

/**
 * 域：开始标记带 `w:dirty`，更新域时由办公软件重算；`cached` 是更新前显示的缓存值。
 * `code` 是域指令原文，只接受程序内的常量。
 */
export function wordField(code: string, cached: string): string {
  return (
    '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    wordRun(cached) +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  );
}

/** 书签包住一段内容；起止标记用同一个编号配对，页码引用按书签名定位。 */
export function wordBookmark(id: number, name: string, runs: string): string {
  return `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${runs}<w:bookmarkEnd w:id="${id}"/>`;
}

export function wordParagraph(
  runs: string,
  style: Style = "Normal",
  keepNext = false,
  align?: "left",
): string {
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${keepNext ? "<w:keepNext/>" : ""}${align ? '<w:jc w:val="left"/>' : ""}</w:pPr>${runs}</w:p>`;
}

export function draftParagraph(value: string, style?: Style): string {
  return wordParagraph(wordRun(value), style);
}
