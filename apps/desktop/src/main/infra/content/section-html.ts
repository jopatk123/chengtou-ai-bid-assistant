import { isDocumentCharacter } from "../../document-text";

/**
 * Strict text-only subset of the tender body format (FR-WRT §5.7).
 * This is a validator, not a sanitizer: callers must reject the whole result
 * on failure. It accepts paragraphs and flat lists, not figures or tables.
 */
const marker = "<!-- yibiao:block -->";
const MAX_LENGTH = 500_000;
const MAX_DEPTH = 64;
const inline = new Set(["strong", "em", "u", "sup", "sub"]);
const topLevel = /<(p|ol|ul)([ \t][^<>\r\n]*)>/y;
const attribute = /[ \t]+([a-z][a-z0-9-]*)[ \t]*=[ \t]*(["'])([^"']*)\2/y;
const blockId = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const orderedStart = /^[1-9][0-9]{0,9}$/;
const listWhitespace = /[ \t\r\n]/;
const tag = /<(\/?)([a-z]+)([ \t]*\/?)>/y;
const leadingLines = /(?:[ \t]*\r?\n)*/y;
const endOfLine = /\r?\n/y;
const betweenBlocks = /[ \t]*\r?\n(?:[ \t]*\r?\n)+/y;
const onlySpace = /[ \t\r\n]*$/y;
const entity =
  /&(?:amp|lt|gt|quot|apos|nbsp|#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6}));/y;

type ErrorCode =
  | "empty"
  | "limit"
  | "marker"
  | "block"
  | "list_item"
  | "duplicate_id"
  | "separator"
  | "tag"
  | "unclosed"
  | "mismatch"
  | "entity"
  | "character";

type BlockKind = "p" | "ol" | "ul";
type Block = {
  kind: BlockKind;
  id: string;
  start: number;
  end: number;
  listStart?: number;
};

export type SectionHtmlValidation =
  | { ok: true; blocks: Block[] }
  | {
      ok: false;
      issue: {
        code: ErrorCode;
        message: string;
        /** UTF-16 offset, zero-based. Line and column are one-based. */
        offset: number;
        line: number;
        column: number;
      };
    };

function at(pattern: RegExp, input: string, offset: number) {
  pattern.lastIndex = offset;
  return pattern.exec(input);
}

function blockAttributes(kind: BlockKind, source: string) {
  let offset = 0;
  let id: string | undefined;
  let listStart: number | undefined;
  while (!at(onlySpace, source, offset)) {
    const match = at(attribute, source, offset);
    if (!match) return null;
    const [, name, , value] = match;
    if (name === "id" && id === undefined && blockId.test(value)) {
      id = value;
    } else if (
      name === "start" &&
      kind === "ol" &&
      listStart === undefined &&
      orderedStart.test(value) &&
      Number(value) <= 2_147_483_647
    ) {
      listStart = Number(value);
    } else {
      return null;
    }
    offset += match[0].length;
  }
  return id ? { id, ...(listStart === undefined ? {} : { listStart }) } : null;
}

export function validateSectionHtml(input: string): SectionHtmlValidation {
  let offset = 0;
  const ids = new Set<string>();
  const blocks: Block[] = [];
  const fail = (code: ErrorCode, message: string): SectionHtmlValidation => {
    const prefix = input.slice(0, offset);
    return {
      ok: false,
      issue: {
        code,
        message,
        offset,
        line: prefix.split("\n").length,
        column: offset - prefix.lastIndexOf("\n"),
      },
    };
  };

  if (input.length > MAX_LENGTH)
    return fail("limit", "单节正文超过 500,000 个字符。");
  if (at(onlySpace, input, 0)) return fail("empty", "正文至少需要一个区块。");
  offset = at(leadingLines, input, 0)![0].length;
  while (offset < input.length) {
    if (!input.startsWith(marker, offset))
      return fail("marker", "每个顶层区块前必须有独立的块标记。");
    offset += marker.length;
    const newline = at(endOfLine, input, offset);
    if (!newline) return fail("marker", "块标记必须独占一行。");
    offset += newline[0].length;

    const start = offset;
    const open = at(topLevel, input, offset);
    if (!open) return fail("block", "此处需要带合法 id 的段落或列表。");
    const kind = open[1] as BlockKind;
    const attrs = blockAttributes(kind, open[2]);
    if (!attrs)
      return fail("block", "区块 id 或属性无效；仅有序列表允许合法的 start。");
    if (ids.has(attrs.id))
      return fail("duplicate_id", "区块 id 在本节内重复。");
    ids.add(attrs.id);
    offset += open[0].length;

    const stack: string[] = [kind];
    let items = 0;
    while (stack.length) {
      if (offset === input.length)
        return fail("unclosed", "缺少结束标签 </" + stack.at(-1) + ">。");
      const char = input[offset];
      const atListRoot = stack.length === 1 && kind !== "p";
      if (atListRoot && char !== "<") {
        if (!listWhitespace.test(char))
          return fail("list_item", "列表项之外只能有换行或空白。");
        offset++;
        continue;
      }
      if (char === "<") {
        const match = at(tag, input, offset);
        if (!match)
          return fail("tag", "标签格式不正确，或使用了不允许的属性。");
        const [, closing, name, tail] = match;
        const selfClosing = tail.endsWith("/");
        if (closing) {
          if (selfClosing || stack.at(-1) !== name)
            return fail(
              "mismatch",
              "此处需要结束标签 </" + stack.at(-1) + ">。",
            );
          if (atListRoot && items === 0)
            return fail("list_item", "列表至少需要一个直接子项 <li>。");
          stack.pop();
        } else if (atListRoot) {
          if (name !== "li" || selfClosing)
            return fail("list_item", "列表只允许 <li> 作为直接子项。");
          items++;
          stack.push(name);
        } else if (name !== "br") {
          if (selfClosing || !inline.has(name))
            return fail("tag", "段落或列表项内只允许受支持的行内标签及换行。");
          if (stack.length >= MAX_DEPTH)
            return fail("limit", "行内标签嵌套过深。");
          stack.push(name);
        }
        offset += match[0].length;
      } else if (char === "&") {
        const match = at(entity, input, offset);
        if (!match) return fail("entity", "此处的字符引用无效或不受支持。");
        if (match[1] || match[2]) {
          const code = match[1] ? Number(match[1]) : parseInt(match[2], 16);
          if (!isDocumentCharacter(code) || (code >= 0x7f && code <= 0x9f))
            return fail("entity", "此处的数字字符引用不能写入正文。");
        }
        offset += match[0].length;
      } else {
        const code = input.codePointAt(offset)!;
        if (!isDocumentCharacter(code))
          return fail("character", "正文包含无法写入文档的字符。");
        offset += code > 0xffff ? 2 : 1;
      }
    }
    blocks.push({ kind, ...attrs, start, end: offset });
    if (at(onlySpace, input, offset)) break;
    const separator = at(betweenBlocks, input, offset);
    if (!separator)
      return fail("separator", "相邻顶层区块之间至少留一行空行。");
    offset += separator[0].length;
  }
  return { ok: true, blocks };
}
