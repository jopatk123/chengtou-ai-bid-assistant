import type { TechnicalDraftSnapshot } from "@chengtou/contracts";
import type { DefaultTreeAdapterTypes } from "parse5";
import { assertDocumentText } from "../../modules/analysis/document-text";
import {
  wordNamespaces,
  wordParagraph,
  wordRun,
} from "../../modules/export/draft-word-ml";
import {
  attributeText,
  childElements,
  elementText,
  parseSectionBlocks,
} from "./section-html-blocks";
import { responseColumnWidths, tableColumnWidths } from "./table-column-widths";

type Node = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;

type TextStyle = {
  bold?: true;
  italic?: true;
  underlined?: true;
  baseline?: "superscript" | "subscript";
};

export type SectionImage = {
  /** word/_rels/document.xml.rels 里的关系编号。 */
  relationshipId: string;
  /** 文档内唯一的图形编号。 */
  drawingId: number;
  /** 显示尺寸，单位 EMU。 */
  width: number;
  height: number;
};

/** 图片无法嵌入时的占位文字。 */
export const FIGURE_PLACEHOLDER = "【待填写：图片无法导出】";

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

/**
 * 新快照按内容分列。历史快照等分，只有 template-v2 把余宽补入末列。
 * 不传版心宽度时沿用样式加入之前的 A4 版心。
 */
const LEGACY_TEXT_WIDTH = 9026;

function tableXml(
  table: Element,
  columns: number,
  textWidth: number,
  layout: TechnicalDraftSnapshot["styleLayout"],
): string {
  const styled = layout !== undefined;
  const [caption, header, body] = childElements(table);
  const width = Math.floor(textWidth / columns);
  const tableRows = [childElements(header)[0], ...childElements(body)];
  const responseWidths =
    layout === "template-v4"
      ? responseColumnWidths(
          childElements(tableRows[0]).map(elementText),
          textWidth,
        )
      : undefined;
  const widths =
    responseWidths ??
    (layout === "template-v3" || layout === "template-v4"
      ? tableColumnWidths(
          Array.from({ length: columns }, (_, column) =>
            tableRows.map((row) =>
              elementText(childElements(row)[column] ?? row),
            ),
          ),
          textWidth,
        )
      : Array.from({ length: columns }, (_, i) =>
          styled && i === columns - 1
            ? textWidth - width * (columns - 1)
            : width,
        ));
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  function rowXml(row: Element, heading: boolean) {
    const cells = childElements(row)
      .map((cell, index) => {
        const color = heading ? '<w:shd w:fill="EEF2F6"/>' : "";
        const text = runs(
          cell.childNodes,
          heading ? { bold: true } : undefined,
        );
        return `<w:tc><w:tcPr><w:tcW w:w="${widths[index]}" w:type="dxa"/>${color}</w:tcPr>${wordParagraph(text, styled ? "TableText" : "Normal", false, responseWidths ? "left" : undefined)}</w:tc>`;
      })
      .join("");
    const properties = heading ? "<w:trPr><w:tblHeader/></w:trPr>" : "";
    return `<w:tr>${properties}${cells}</w:tr>`;
  }

  const rows =
    rowXml(childElements(header)[0], true) +
    childElements(body)
      .map((row) => rowXml(row, false))
      .join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((name) => `<w:${name} w:val="single" w:sz="4" w:color="AAB5C1"/>`)
    .join("");
  return (
    wordParagraph(runs(caption.childNodes), "Normal", true) +
    `<w:tbl><w:tblPr><w:tblW w:w="${styled ? textWidth : width * columns}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`
  );
}

function attributeValue(value: string): string {
  assertDocumentText(value);
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function imageParagraph(
  image: SectionImage,
  description: string,
  styled: boolean,
): string {
  const { relationshipId, drawingId, width, height } = image;
  const name = attributeValue("图片 " + drawingId);
  const descr = attributeValue(description);
  // 固定行距会裁切行内图片；首行缩进还会把满宽图片推出版心。
  const layout = styled
    ? '<w:spacing w:line="240" w:lineRule="auto"/><w:ind w:firstLineChars="0" w:firstLine="0"/>'
    : "";
  return (
    `<w:p><w:pPr><w:keepNext/>${layout}<w:jc w:val="center"/></w:pPr><w:r><w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
    `<wp:extent cx="${width}" cy="${height}"/>` +
    `<wp:docPr id="${drawingId}" name="${name}" descr="${descr}"/>` +
    `<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>` +
    `<a:graphic><a:graphicData uri="${wordNamespaces.pic}">` +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${drawingId}" name="${name}" descr="${descr}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${relationshipId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  );
}

/**
 * Turns the supported body format into editable Word paragraphs and tables.
 * 配图能解析到图片时嵌入为行内图片，否则写占位段落；图注始终保留。
 */
export function sectionWordXml(
  html: string,
  resolveImage?: (assetId: string) => SectionImage | null,
  textWidth: number = LEGACY_TEXT_WIDTH,
  layout?: TechnicalDraftSnapshot["styleLayout"],
): string {
  return parseSectionBlocks(html)
    .map(({ block, node }) => {
      if (block.table)
        return tableXml(node, block.table.columns, textWidth, layout);
      if (block.kind === "p") return wordParagraph(runs(node.childNodes));
      if (block.kind === "figure") {
        const [, image, caption] = childElements(node);
        const assetRef = block.figure!.assetRef;
        const embedded = assetRef ? (resolveImage?.(assetRef) ?? null) : null;
        const body = embedded
          ? imageParagraph(
              embedded,
              attributeText(image, "alt"),
              layout !== undefined,
            )
          : wordParagraph(wordRun(FIGURE_PLACEHOLDER), "DraftNote");
        return body + wordParagraph(runs(caption.childNodes), "FigureCaption");
      }

      return childElements(node)
        .map((item, index) => {
          const label =
            block.kind === "ol" ? `${(block.listStart ?? 1) + index}. ` : "• ";
          return wordParagraph(wordRun(label) + runs(item.childNodes));
        })
        .join("");
    })
    .join("");
}
