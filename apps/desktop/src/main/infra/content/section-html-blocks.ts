import type { SectionBodyBlock } from "@chengtou/contracts";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import {
  validateSectionHtml,
  type SectionHtmlValidation,
} from "./section-html";

type Node = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;
type Block = Extract<SectionHtmlValidation, { ok: true }>["blocks"][number];

export function childElements(node: Element): Element[] {
  return node.childNodes.filter((child) => "tagName" in child);
}

export function parseSectionBlocks(
  html: string,
): { block: Block; node: Element }[] {
  const checked = validateSectionHtml(html);
  if (!checked.ok) throw new Error("正文格式无效，无法读取受限正文。");

  return checked.blocks.map((block) => {
    const [node] = parseFragment(html.slice(block.start, block.end)).childNodes;
    if (!node || !("tagName" in node)) throw new Error("正文区块无法读取。");
    return { block, node };
  });
}

function text(node: Node): string {
  if ("value" in node) return node.value;
  if (!("tagName" in node)) return "";
  return node.tagName === "br" ? "\n" : node.childNodes.map(text).join("");
}

export function sectionPreviewBlocks(html: string): SectionBodyBlock[] {
  return parseSectionBlocks(html).map(({ block, node }) => {
    if (block.kind === "p") return { kind: "paragraph", text: text(node) };
    if (block.kind === "table") {
      const [caption, head, body] = childElements(node);
      return {
        kind: "table",
        caption: text(caption),
        headings: childElements(childElements(head)[0]).map(text),
        rows: childElements(body).map((row) => childElements(row).map(text)),
      };
    }
    return {
      kind: "list",
      start: block.kind === "ol" ? (block.listStart ?? 1) : null,
      items: childElements(node).map(text),
    };
  });
}

export function sectionPreviewParagraphs(blocks: readonly SectionBodyBlock[]) {
  return blocks.flatMap((block) => {
    switch (block.kind) {
      case "paragraph":
        return [block.text];
      case "list":
        return block.items;
      case "table":
        return [
          block.caption,
          block.headings.join(" "),
          ...block.rows.map((row) => row.join(" ")),
        ];
    }
  });
}
