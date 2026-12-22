import { countSectionText, FACT_PLACEHOLDER } from "@chengtou/contracts";
import JSZip from "jszip";
import { FIGURE_PLACEHOLDER } from "../../infra/content/section-word-ml";
import {
  descendants,
  parseXml,
  wordParagraphText,
} from "../../infra/openxml/xml-node";

export interface DraftExportStats {
  /** 导出件正文的字数，口径同 `countSectionText`；页眉页脚不计入。 */
  words: number;
  /** 导出件里的待填写标记数，含无法导出的图片。 */
  placeholders: number;
}

/**
 * 从导出件读出字数和待填写数量（FR-EXP-07）。按段落统计，
 * 同一段落拆成多个文字块时先拼回再计数；页眉页脚不在正文部件里，不计入。
 * 域（目录、页码引用）的缓存值由办公软件更新域后重算，不计入。
 */
export async function measureDraftExport(
  contents: Buffer,
): Promise<DraftExportStats> {
  const zip = await JSZip.loadAsync(contents);
  const document = zip.file("word/document.xml");
  if (!document) throw new Error("导出件缺少正文部件。");
  const paragraphs = descendants(
    parseXml(await document.async("string")),
    "w:p",
  ).map((paragraph) => wordParagraphText(paragraph).text);
  return {
    words: countSectionText(paragraphs),
    placeholders: paragraphs.reduce(
      (sum, text) =>
        sum +
        (text.split(FACT_PLACEHOLDER).length - 1) +
        (text.split(FIGURE_PLACEHOLDER).length - 1),
      0,
    ),
  };
}
