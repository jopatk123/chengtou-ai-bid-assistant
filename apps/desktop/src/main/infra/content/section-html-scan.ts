import { isDocumentCharacter } from "../../modules/analysis/document-text";

/**
 * 受限正文的扫描原语：段落、列表、表格和配图共用同一套标签、属性与字符引用规则。
 */

/** 无属性的开标签、闭标签与自闭合写法。 */
export const tag = /<(\/?)([a-z]+)([ \t]*\/?)>/y;

/** 属性：值用单引号或双引号括起，值内不再出现引号。 */
export const attribute =
  /[ \t]+([a-z][a-z0-9-]*)[ \t]*=[ \t]*(["'])([^"']*)\2/y;

const entity =
  /&(?:amp|lt|gt|quot|apos|nbsp|#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6}));/y;
const named: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

export function at(pattern: RegExp, input: string, offset: number) {
  pattern.lastIndex = offset;
  return pattern.exec(input);
}

export type Character =
  | { ok: true; text: string; length: number }
  | { ok: false; code: "entity" | "character"; message: string };

/** 读取一个字符或一处字符引用，返回解码后的文字和消耗的长度。 */
export function readCharacter(input: string, offset: number): Character {
  if (input[offset] === "&") {
    const match = at(entity, input, offset);
    if (!match)
      return {
        ok: false,
        code: "entity",
        message: "此处的字符引用无效或不受支持。",
      };
    if (match[1] || match[2]) {
      const code = match[1] ? Number(match[1]) : parseInt(match[2], 16);
      if (!isDocumentCharacter(code) || (code >= 0x7f && code <= 0x9f))
        return {
          ok: false,
          code: "entity",
          message: "此处的数字字符引用不能写入正文。",
        };
      return {
        ok: true,
        text: String.fromCodePoint(code),
        length: match[0].length,
      };
    }
    return {
      ok: true,
      text: named[match[0].slice(1, -1)],
      length: match[0].length,
    };
  }
  const code = input.codePointAt(offset)!;
  if (!isDocumentCharacter(code))
    return {
      ok: false,
      code: "character",
      message: "正文包含无法写入文档的字符。",
    };
  return { ok: true, text: input[offset], length: code > 0xffff ? 2 : 1 };
}

/** 属性值里的文字与字符引用；尖括号必须写成字符引用。返回解码后的文字。 */
export function readAttributeText(value: string): string | null {
  let offset = 0;
  let text = "";
  while (offset < value.length) {
    if (value[offset] === "<" || value[offset] === ">") return null;
    const result = readCharacter(value, offset);
    if (!result.ok) return null;
    text += result.text;
    offset += result.length;
  }
  return text;
}
