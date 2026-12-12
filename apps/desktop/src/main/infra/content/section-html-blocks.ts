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

/** 元素或文本节点的可见文字；表格列宽与预览共用同一取字口径。 */
export function elementText(node: Node): string {
  if ("value" in node) return node.value;
  if (!("tagName" in node)) return "";
  return node.tagName === "br"
    ? "\n"
    : node.childNodes.map(elementText).join("");
}

export function attributeText(element: Element, name: string): string {
  return element.attrs.find((attr) => attr.name === name)?.value ?? "";
}

/** parse5 把 template 的内容放在独立的文档片段里。 */
function promptText(template: Element): string {
  const { content } = template as DefaultTreeAdapterTypes.Template;
  return content.childNodes.map(elementText).join("");
}

/** 配图块的完整签名，按出现顺序；用于核对改写前后的配图没有变化。 */
export function sectionFigureSignatures(
  blocks: readonly SectionBodyBlock[],
): string[] {
  return blocks
    .filter((block) => block.kind === "figure")
    .map((block) => JSON.stringify(block));
}

export function sectionPreviewBlocks(html: string): SectionBodyBlock[] {
  return parseSectionBlocks(html).map(({ block, node }) => {
    if (block.kind === "p")
      return { kind: "paragraph", text: elementText(node) };
    if (block.kind === "table") {
      const [caption, head, body] = childElements(node);
      return {
        kind: "table",
        caption: elementText(caption),
        headings: childElements(childElements(head)[0]).map(elementText),
        rows: childElements(body).map((row) =>
          childElements(row).map(elementText),
        ),
      };
    }
    if (block.kind === "figure") {
      const [template, image, caption] = childElements(node);
      const { generation, size, fit, assetRef } = block.figure!;
      return {
        kind: "figure",
        generation,
        size,
        fit,
        alt: attributeText(image, "alt"),
        caption: elementText(caption),
        prompt: promptText(template),
        assetId: assetRef,
      };
    }
    return {
      kind: "list",
      start: block.kind === "ol" ? (block.listStart ?? 1) : null,
      items: childElements(node).map(elementText),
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
      case "figure":
        return block.caption ? [block.caption] : [];
    }
  });
}
