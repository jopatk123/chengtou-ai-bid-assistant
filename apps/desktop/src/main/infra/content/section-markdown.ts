import { isDocumentCharacter } from "../../modules/analysis/document-text";
import { validateSectionHtml } from "./section-html";
import { readMarkdownFigure } from "./section-markdown-figure";
import { readMarkdownTable } from "./section-markdown-table";

type IssueCode =
  "empty" | "limit" | "scope" | "syntax" | "numbering" | "invalid_html";

type Conversion =
  | { ok: true; html: string }
  | { ok: false; issue: { code: IssueCode; line: number; message: string } };

type TextPart = { html: string; hardBreak: boolean };
type Block =
  | { kind: "p"; lines: TextPart[] }
  | { kind: "table"; html: string }
  | { kind: "figure"; attributes: string; body: string }
  | { kind: "ul"; bullet: string; items: string[] }
  | { kind: "ol"; start: number; items: string[] };

const MAX_INPUT_LENGTH = 100_000;
const MAX_LIST_NUMBER = 2_147_483_647;
const scopeId = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const ordered = /^([1-9][0-9]{0,9})\.([ \t]+)(.+)$/;
const unordered = /^([-+*])([ \t]+)(.+)$/;
const blockSyntax = /^(?:#{1,6}(?:[ \t]|$)|>|[-=]+$|(?:[-*_][ \t]*){3,}$)/;
const otherListSyntax = /^(?:[0-9]+[.)](?:[ \t]|$)|[-+*]$)/;
const otherInlineSyntax =
  /[\x60[\]\\|*]|~~|<(?=[!?/A-Za-z])|&(?:#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]+);|(?:^|[^\p{L}\p{N}])_+\S|\S_+(?=$|[^\p{L}\p{N}])/u;
/** 独占一行的图片引用；正文子集没有配图区块，降级成占位段落。 */
const imageReference = /^!\[([^\][]*)\]\(([^()\s<>"']+)\)$/;
const unsupportedAlt = /[\x60[\]\\|*_~<>&]/;
const figurePlaceholder = /^【配图占位(?:：[^【】]*)?】$/u;

/** 配图占位段落文本；转换与导出警告共用同一写法。 */
export function figurePlaceholderText(alt: string) {
  return alt ? "【配图占位：" + alt + "】" : "【配图占位】";
}

/** 正文段落是否只是配图占位；正文子集尚无配图区块。 */
export function isFigurePlaceholder(text: string) {
  return figurePlaceholder.test(text.trim());
}

function escapeText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function plainText(text: string): string | null {
  if (unsupportedAlt.test(text)) return null;
  for (const char of text) {
    if (!isDocumentCharacter(char.codePointAt(0)!)) return null;
  }
  return escapeText(text);
}

/** 提示词等字面文字：不做任何标记解析，尖括号和 & 统一写成字符引用。 */
function literalText(text: string): string | null {
  for (const char of text) {
    if (!isDocumentCharacter(char.codePointAt(0)!)) return null;
  }
  return escapeText(text);
}

function inlineHtml(text: string): string | null {
  for (const char of text) {
    if (!isDocumentCharacter(char.codePointAt(0)!)) return null;
  }
  const parts: string[] = [];
  let cursor = 0;
  for (const token of text.matchAll(/\*\*([^*]+)\*\*|\*([^*]+)\*/g)) {
    const raw = text.slice(cursor, token.index);
    const content = token[1] ?? token[2];
    if (
      content.trim() !== content ||
      !content ||
      otherInlineSyntax.test(raw) ||
      otherInlineSyntax.test(content)
    )
      return null;
    const kind = token[1] !== undefined ? "strong" : "em";
    parts.push(
      escapeText(raw),
      "<" + kind + ">" + escapeText(content) + "</" + kind + ">",
    );
    cursor = token.index + token[0].length;
  }
  const remaining = text.slice(cursor);
  if (otherInlineSyntax.test(remaining)) return null;
  parts.push(escapeText(remaining));
  return parts.join("");
}

/**
 * Deliberately narrow fallback for model output, not a Markdown renderer.
 * Never return partial HTML or try to repair an unsupported construct.
 */
export function convertSectionMarkdown(
  input: string,
  sectionPrefix: string,
): Conversion {
  const fail = (
    code: IssueCode,
    line: number,
    message: string,
  ): Conversion => ({
    ok: false,
    issue: { code, line, message },
  });
  if (!scopeId.test(sectionPrefix))
    return fail("scope", 1, "章节前缀须以英文字母开头，最长 48 个字符。");
  if (input.length > MAX_INPUT_LENGTH)
    return fail("limit", 1, "Markdown 正文超过 100,000 个字符。");

  const blocks: Block[] = [];
  let current: Exclude<Block, { kind: "table" | "figure" }> | undefined;
  const lines = input.split(/\r\n?|\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = index + 1;
    const raw = lines[index];
    let end = raw.length;
    while (end > 0 && (raw[end - 1] === " " || raw[end - 1] === "\t")) end--;
    const text = raw.slice(0, end);
    if (!text) {
      current = undefined;
      continue;
    }
    let header = index + 1;
    if (text.startsWith("表：")) {
      while (header < lines.length && /^[ \t]*$/.test(lines[header])) header++;
    }
    if (text.startsWith("表：") && lines[header]?.startsWith("|")) {
      if (current) return fail("syntax", line, "表格前须留空行。");
      const table = readMarkdownTable(lines, index, header, inlineHtml);
      if (!table.ok) return fail("syntax", table.line, table.message);
      blocks.push({ kind: "table", html: table.html });
      index = table.next - 1;
      continue;
    }
    if (text.startsWith("图：")) {
      if (current) return fail("syntax", line, "配图前须留空行。");
      const figure = readMarkdownFigure(lines, index, plainText, literalText);
      if (!figure.ok) return fail("syntax", figure.line, figure.message);
      blocks.push({
        kind: "figure",
        attributes: figure.attributes,
        body: figure.body,
      });
      index = figure.next - 1;
      continue;
    }
    const image = imageReference.exec(text);
    if (image) {
      if (current) return fail("syntax", line, "图片占位前须留空行。");
      const following = lines[index + 1];
      if (following !== undefined && /[^ \t]/.test(following))
        return fail("syntax", line + 1, "图片占位后须留空行。");
      const alt = plainText(image[1]);
      if (alt === null) return fail("syntax", line, "图片说明只能包含纯文字。");
      blocks.push({
        kind: "p",
        lines: [
          {
            html: figurePlaceholderText(alt),
            hardBreak: false,
          },
        ],
      });
      continue;
    }
    if (/^[ \t]/.test(text) || blockSyntax.test(text))
      return fail(
        "syntax",
        line,
        "请使用无缩进的段落、单层列表或受支持的表格。",
      );

    const order = ordered.exec(text);
    const bullet = unordered.exec(text);
    if (!order && !bullet && otherListSyntax.test(text))
      return fail("numbering", line, "列表项缺少内容或编号不受支持。");

    const kind = order ? "ol" : bullet ? "ul" : "p";
    if (current && current.kind !== kind)
      return fail("syntax", line, "段落与不同类型列表之间须留空行。");
    const item = order ?? bullet;
    const content = item?.[3] ?? text;
    if (item) {
      const markerWidth = item[1].length + (order ? 1 : 0);
      let column = markerWidth;
      for (const char of item[2])
        column += char === "\t" ? 4 - (column % 4) : 1;
      if (
        column - markerWidth > 4 ||
        blockSyntax.test(content) ||
        unordered.test(content) ||
        otherListSyntax.test(content)
      )
        return fail("syntax", line, "列表项只能包含文字与支持的行内格式。");
    }
    const html = inlineHtml(content);
    if (html === null)
      return fail("syntax", line, "存在不支持或未闭合的 Markdown 标记。");

    if (order) {
      const n = Number(order[1]);
      if (n > MAX_LIST_NUMBER)
        return fail("numbering", line, "列表编号超过范围。");
      if (current?.kind === "ol") {
        if (n !== current.start + current.items.length)
          return fail("numbering", line, "有序列表编号不连续，请先核对。");
        current.items.push(html);
      } else {
        current = { kind: "ol", start: n, items: [html] };
        blocks.push(current);
      }
    } else if (bullet) {
      if (current?.kind === "ul") {
        if (current.bullet !== bullet[1])
          return fail("syntax", line, "同一列表须使用相同的项目符号。");
        current.items.push(html);
      } else {
        current = { kind: "ul", bullet: bullet[1], items: [html] };
        blocks.push(current);
      }
    } else {
      const part = { html, hardBreak: raw.endsWith("  ") };
      if (current?.kind === "p") current.lines.push(part);
      else {
        current = { kind: "p", lines: [part] };
        blocks.push(current);
      }
    }
  }
  if (!blocks.length) return fail("empty", 1, "Markdown 正文为空。");
  const html = blocks
    .map((block, index) => {
      const id = sectionPrefix + "-b" + (index + 1);
      let body: string;
      let extra = "";
      if (block.kind === "p") {
        body = block.lines
          .map(
            (line, i) =>
              line.html +
              (i === block.lines.length - 1
                ? ""
                : line.hardBreak
                  ? "<br>"
                  : " "),
          )
          .join("");
      } else if (block.kind === "table") {
        body = block.html;
        extra = ' data-yb-preset="headerRow"';
      } else if (block.kind === "figure") {
        body = block.body;
        extra = block.attributes;
      } else {
        body = block.items.map((item) => "<li>" + item + "</li>").join("");
        if (block.kind === "ol" && block.start !== 1)
          extra = ' start="' + block.start + '"';
      }
      return (
        "<!-- yibiao:block -->\n<" +
        block.kind +
        ' id="' +
        id +
        '"' +
        extra +
        ">" +
        body +
        "</" +
        block.kind +
        ">"
      );
    })
    .join("\n\n");
  const checked = validateSectionHtml(html);
  if (!checked.ok) {
    return fail(
      "invalid_html",
      1,
      "转换后的正文未通过校验：" + checked.issue.message,
    );
  }
  return { ok: true, html };
}
