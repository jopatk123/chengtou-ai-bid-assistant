import {
  isAssetId,
  type FigureFit,
  type FigureGeneration,
  type FigureSize,
} from "@chengtou/contracts";
import { at, attribute, readAttributeText } from "./section-html-scan";

type Inline =
  | { ok: true; end: number; text: string }
  | { ok: false; offset: number; reason: "inline" };

export type SectionFigure = {
  generation: FigureGeneration;
  size: FigureSize;
  fit: FigureFit;
  /** 程序绑定的资源编号；模型输出的配图尚未绑定时为空。 */
  assetRef: string | null;
  /** 提示词原文。 */
  prompt: string;
  /** `img` 属性区的起点；程序在这里写入资源编号。 */
  imageStart: number;
};

export type FigureResult =
  | {
      ok: true;
      end: number;
      assetRef: string | null;
      prompt: string;
      imageStart: number;
    }
  | { ok: false; offset: number; reason: "structure" | "inline" };

const space = /[ \t\r\n]*/y;
const promptTemplate =
  /<template[ \t]+data-yb-role[ \t]*=[ \t]*(["'])prompt\1[ \t]*>/y;
const imageOpen = /<img/y;
const imageClose = /[ \t]*\/?>/y;

/**
 * 配图区块的固定结构（功能需求 §5.7.1）：提示词 template、带 alt 的 img、图注 figcaption
 * 各一个并依次出现。资源编号由程序绑定，模型输出的配图可以不带。
 */
export function readSectionFigure(
  input: string,
  start: number,
  readText: (start: number, endTag: string, textOnly: boolean) => Inline,
): FigureResult {
  let offset = start;
  const structure = (): FigureResult => ({
    ok: false,
    offset,
    reason: "structure",
  });
  function whitespace() {
    space.lastIndex = offset;
    offset += space.exec(input)![0].length;
  }
  function take(text: string) {
    whitespace();
    if (!input.startsWith(text, offset)) return false;
    offset += text.length;
    return true;
  }
  function read(endTag: string, textOnly: boolean) {
    const result = readText(offset, endTag, textOnly);
    if (result.ok) offset = result.end;
    return result;
  }

  whitespace();
  const template = at(promptTemplate, input, offset);
  if (!template) return structure();
  offset += template[0].length;
  // readText 读到结束标签为止，结束标签本身已消耗。
  const prompt = read("template", true);
  if (!prompt.ok) return prompt;
  if (!prompt.text.trim()) return structure();

  whitespace();
  const image = at(imageOpen, input, offset);
  if (!image) return structure();
  offset += image[0].length;
  const imageStart = offset;
  let alt: string | null | undefined;
  let assetRef: string | null = null;
  let referenced = false;
  while (true) {
    const close = at(imageClose, input, offset);
    if (close) {
      offset += close[0].length;
      break;
    }
    const match = at(attribute, input, offset);
    if (!match) return structure();
    const [, name, , value] = match;
    if (name === "alt" && alt === undefined) {
      alt = readAttributeText(value);
    } else if (
      name === "data-yb-asset-ref" &&
      !referenced &&
      isAssetId(value)
    ) {
      assetRef = value;
      referenced = true;
    } else {
      return structure();
    }
    offset += match[0].length;
  }
  if (!alt?.trim()) return structure();

  if (!take("<figcaption>")) return structure();
  const caption = read("figcaption", false);
  if (!caption.ok) return caption;
  if (!take("</figure>")) return structure();
  return { ok: true, end: offset, assetRef, prompt: prompt.text, imageStart };
}
