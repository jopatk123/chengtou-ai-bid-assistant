import mammoth from "mammoth";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import type { SourceBlock } from "@chengtou/contracts";

type Node = DefaultTreeAdapterTypes.ChildNode;
function nodeText(node: Node): string {
  if ("value" in node) return node.value;
  if (!("tagName" in node)) return "";
  if (node.tagName === "br") return "\n";
  const text = node.childNodes.map(nodeText).join("");
  return node.tagName === "p" ? text + "\n" : text;
}

export async function extractBlocks(buffer: Buffer): Promise<SourceBlock[]> {
  const { value } = await mammoth.convertToHtml(
    { buffer },
    {
      includeEmbeddedStyleMap: false,
      externalFileAccess: false,
      convertImage: mammoth.images.imgElement(async () => ({ src: "" })),
      styleMap: Array.from({ length: 9 }, (_, i) => {
        const level = i + 1;
        return [
          `p.Heading${level} => h${level}:fresh`,
          `p[style-name='标题 ${level}'] => h${level}:fresh`,
        ];
      }).flat(),
    },
  );
  const blocks: SourceBlock[] = [];
  function visit(node: Node) {
    if (!("tagName" in node)) return;
    const tag = node.tagName;
    if (tag === "table") {
      const rows: string[][] = [];
      function collectRows(el: DefaultTreeAdapterTypes.Element) {
        for (const child of el.childNodes) {
          if (!("tagName" in child)) continue;
          if (child.tagName === "tr")
            rows.push(
              child.childNodes
                .filter(
                  (cell) =>
                    "tagName" in cell && ["td", "th"].includes(cell.tagName),
                )
                .map((cell) => nodeText(cell).trim()),
            );
          else collectRows(child);
        }
      }
      collectRows(node);
      blocks.push({
        ordinal: blocks.length,
        kind: "table",
        rows,
        text: rows.map((row) => row.join(" | ")).join("\n"),
      });
    } else if (tag === "p" || /^h[1-9]$/.test(tag)) {
      const text = nodeText(node).trim();
      if (text)
        blocks.push({
          ordinal: blocks.length,
          kind: tag === "p" ? "paragraph" : "heading",
          level: tag === "p" ? undefined : Number(tag.slice(1)),
          text,
        });
    } else if (tag === "li") {
      // Mammoth 将列表项的首段直接放入 li，嵌套列表保留自己的块。
      let inline = "";
      const flush = () => {
        if (inline.trim())
          blocks.push({
            ordinal: blocks.length,
            kind: "paragraph",
            text: inline.trim(),
          });
        inline = "";
      };
      for (const child of node.childNodes) {
        if (
          "tagName" in child &&
          ["ol", "ul", "p", "table"].includes(child.tagName)
        ) {
          flush();
          visit(child);
        } else inline += nodeText(child);
      }
      flush();
    } else node.childNodes.forEach(visit);
  }
  parseFragment(value).childNodes.forEach(visit);
  return blocks;
}

export function normalizedMarkdown(blocks: SourceBlock[]) {
  return (
    blocks
      .map((block) => {
        if (block.kind === "heading")
          return "#".repeat(Math.min(6, block.level ?? 1)) + " " + block.text;
        if (block.rows?.length) {
          const lines = block.rows.map(
            (row) =>
              "| " +
              row
                .map((cell) =>
                  cell
                    .replaceAll("\\", "\\\\")
                    .replaceAll("|", "\\|")
                    .replaceAll("\n", "<br>"),
                )
                .join(" | ") +
              " |",
          );
          lines.splice(
            1,
            0,
            "| " + block.rows[0].map(() => "---").join(" | ") + " |",
          );
          return lines.join("\n");
        }
        return block.text;
      })
      .join("\n\n") + "\n"
  );
}
