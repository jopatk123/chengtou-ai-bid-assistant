import { assertDocumentText } from "./document-text";

type Style =
  "DraftTitle" | "Heading1" | "Heading2" | "Heading3" | "Normal" | "DraftNote";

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
