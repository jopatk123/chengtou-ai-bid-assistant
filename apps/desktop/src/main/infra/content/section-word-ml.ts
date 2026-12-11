import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { wordParagraph, wordRun } from "../../draft-word-ml";
import { validateSectionHtml } from "./section-html";

type Node = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;

type TextStyle = {
  bold?: true;
  italic?: true;
  underlined?: true;
  baseline?: "superscript" | "subscript";
};

const inlineStyles: Readonly<Record<string, TextStyle>> = {
  strong: { bold: true },
  em: { italic: true },
  u: { underlined: true },
  sup: { baseline: "superscript" },
  sub: { baseline: "subscript" },
};

function runProperties(style: TextStyle): string {
  return [
    style.bold ? "<w:b/>" : "",
    style.italic ? "<w:i/>" : "",
    style.underlined ? '<w:u w:val="single"/>' : "",
    style.baseline ? `<w:vertAlign w:val="${style.baseline}"/>` : "",
  ].join("");
}

function elements(node: Element): Element[] {
  return node.childNodes.filter((child) => "tagName" in child);
}

function runs(nodes: Node[], style: TextStyle = {}): string {
  return nodes
    .map((node) => {
      if ("value" in node) return wordRun(node.value, runProperties(style));
      if (!("tagName" in node)) return "";
      if (node.tagName === "br") return "<w:r><w:br/></w:r>";
      return runs(node.childNodes, { ...style, ...inlineStyles[node.tagName] });
    })
    .join("");
}

function tableXml(table: Element, columns: number): string {
  const [caption, header, body] = elements(table);
  const width = Math.floor(9026 / columns);
  const grid = `<w:gridCol w:w="${width}"/>`.repeat(columns);
  function rowXml(row: Element, heading: boolean) {
    const cells = elements(row)
      .map((cell) => {
        const color = heading ? '<w:shd w:fill="EEF2F6"/>' : "";
        const text = runs(
          cell.childNodes,
          heading ? { bold: true } : undefined,
        );
        return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${color}</w:tcPr>${wordParagraph(text)}</w:tc>`;
      })
      .join("");
    const properties = heading ? "<w:trPr><w:tblHeader/></w:trPr>" : "";
    return `<w:tr>${properties}${cells}</w:tr>`;
  }

  const rows =
    rowXml(elements(header)[0], true) +
    elements(body)
      .map((row) => rowXml(row, false))
      .join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((name) => `<w:${name} w:val="single" w:sz="4" w:color="AAB5C1"/>`)
    .join("");
  return (
    wordParagraph(runs(caption.childNodes), "Normal", true) +
    `<w:tbl><w:tblPr><w:tblW w:w="${width * columns}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`
  );
}

/** Turns the supported body format into editable Word paragraphs and tables. */
export function sectionWordXml(html: string): string {
  const checked = validateSectionHtml(html);
  if (!checked.ok) throw new Error("正文格式无效，无法导出 Word。");

  return checked.blocks
    .map((block) => {
      const [node] = parseFragment(
        html.slice(block.start, block.end),
      ).childNodes;
      if (!node || !("tagName" in node)) throw new Error("正文区块无法读取。");
      if (block.table) return tableXml(node, block.table.columns);
      if (block.kind === "p") return wordParagraph(runs(node.childNodes));

      return elements(node)
        .map((item, index) => {
          const label =
            block.kind === "ol" ? `${(block.listStart ?? 1) + index}. ` : "• ";
          return wordParagraph(wordRun(label) + runs(item.childNodes));
        })
        .join("");
    })
    .join("");
}
