import { assertDocumentText } from "./document-text";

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
  | "Heading1"
  | "Heading2"
  | "Heading3"
  | "Normal"
  | "DraftNote"
  | "FigureCaption";

export function wordRun(value: string, properties = ""): string {
  assertDocumentText(value);
  const text = value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const parts = text
    .split(/\r\n|\r|\n/)
    .map((line) => `<w:t xml:space="preserve">${line}</w:t>`)
    .join("<w:br/>");
  return `<w:r>${properties ? "<w:rPr>" + properties + "</w:rPr>" : ""}${parts}</w:r>`;
}

export function wordParagraph(
  runs: string,
  style: Style = "Normal",
  keepNext = false,
): string {
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${keepNext ? "<w:keepNext/>" : ""}</w:pPr>${runs}</w:p>`;
}

export function draftParagraph(value: string, style?: Style): string {
  return wordParagraph(wordRun(value), style);
}
