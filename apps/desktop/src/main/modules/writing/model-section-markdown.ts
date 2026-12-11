import { createHash } from "node:crypto";
import { convertSectionMarkdown } from "../../infra/content/section-markdown";

export function convertModelSectionMarkdown(
  chapterId: string,
  markdown: string,
) {
  const prefix =
    "model-" +
    createHash("sha256").update(chapterId).digest("hex").slice(0, 24);
  return convertSectionMarkdown(markdown, prefix);
}
