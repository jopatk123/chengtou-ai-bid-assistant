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

export function extractTemplateBlocks(buffer: Buffer) {
  return extractBlocks(buffer, true);
}

export async function extractBlocks(
  buffer: Buffer,
  templateGrid = false,
): Promise<SourceBlock[]> {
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
      // 模版回填按 Word 网格定位。跨行、跨列覆盖的位置保留数组空洞，
      // 使 forEach 只扫描实际单元格。普通招标原件仍用紧凑文本。
      const occupiedUntil: number[] = [];
      function collectRows(el: DefaultTreeAdapterTypes.Element) {
        for (const child of el.childNodes) {
          if (!("tagName" in child)) continue;
          if (child.tagName !== "tr") {
            collectRows(child);
            continue;
          }
          const row: string[] = [];
          let column = 0;
          for (const cell of child.childNodes) {
            if (!("tagName" in cell) || !["td", "th"].includes(cell.tagName))
              continue;
            if (!templateGrid) {
              row.push(nodeText(cell).trim());
              continue;
            }
            while (occupiedUntil[column] > rows.length) column++;
            const span = (name: string, max: number) =>
              Math.min(
                max,
                Math.max(
                  1,
                  Number(
                    cell.attrs.find((attr) => attr.name === name)?.value,
                  ) || 1,
                ),
              );
            const width = span("colspan", 1000);
            const height = span("rowspan", 65534);
            row[column] = nodeText(cell).trim();
            for (let i = 0; i < width; i++)
              occupiedUntil[column++] = rows.length + height;
          }
          rows.push(row);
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
