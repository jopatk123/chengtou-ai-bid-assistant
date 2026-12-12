/**
 * WordML 部件只含元素、属性和叶子元素里的文字（w:t、w:instrText），
 * 没有文本混排；按标签流解析成元素树即可读取样式和分节设置。
 */

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  /** 直接包含的文字内容。 */
  text: string;
  children: XmlNode[];
}

const TAG = /<(?:([!?/])?)([\w:.-]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const MAX_CODE_POINT = 0x10ffff;

function decode(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
    const hex = code[1] === "x" || code[1] === "X";
    const number = Number.parseInt(
      hex ? code.slice(2) : code.slice(1),
      hex ? 16 : 10,
    );
    return Number.isInteger(number) && number >= 0 && number <= MAX_CODE_POINT
      ? String.fromCodePoint(number)
      : whole;
  });
}

/** 解析一个 XML 部件；声明、注释和处理指令被跳过。 */
export function parseXml(source: string): XmlNode {
  const root: XmlNode = {
    name: "#document",
    attrs: {},
    text: "",
    children: [],
  };
  const stack: XmlNode[] = [root];
  let cursor = 0;
  for (const match of source.matchAll(TAG)) {
    const [, prefix, name, rest = ""] = match;
    const top = stack[stack.length - 1];
    top.text += decode(source.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    if (prefix === "!" || prefix === "?") continue;
    if (prefix === "/") {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const node: XmlNode = { name, attrs: {}, text: "", children: [] };
    let attributesEnd = 0;
    for (const attribute of rest.matchAll(ATTRIBUTE)) {
      node.attrs[attribute[1]] = decode(attribute[2] ?? attribute[3] ?? "");
      attributesEnd = attribute.index + attribute[0].length;
    }
    top.children.push(node);
    // 自闭合只看最后一个属性之后的部分，属性值以斜杠结尾不会被误判。
    if (rest.slice(attributesEnd).trim() !== "/") stack.push(node);
  }
  stack[stack.length - 1].text += decode(source.slice(cursor));
  return root;
}

export function child(
  node: XmlNode | undefined,
  name: string,
): XmlNode | undefined {
  return node?.children.find((item) => item.name === name);
}

export function children(node: XmlNode | undefined, name: string): XmlNode[] {
  return node?.children.filter((item) => item.name === name) ?? [];
}

/** 按文档顺序收集所有同名的后代元素。 */
export function descendants(
  node: XmlNode | undefined,
  name: string,
): XmlNode[] {
  const found: XmlNode[] = [];
  const visit = (current: XmlNode) => {
    if (current.name === name) found.push(current);
    for (const item of current.children) visit(item);
  };
  if (node) visit(node);
  return found;
}

/** 读取属性；空字符串视为未设置。 */
export function attr(
  node: XmlNode | undefined,
  name: string,
): string | undefined {
  const value = node?.attrs[name];
  return value === undefined || value === "" ? undefined : value;
}

export interface WordParagraphText {
  text: string;
  /** 段落里是否有 PAGE 域。 */
  pageField: boolean;
}

/**
 * 按显示顺序读出段落文字。域（fldChar 起止、fldSimple）内部的文字属于域结果，
 * 不计入正文；制表符和换行记为空格。
 */
export function wordParagraphText(paragraph: XmlNode): WordParagraphText {
  let text = "";
  let depth = 0;
  let pageField = false;
  const visit = (node: XmlNode) => {
    if (node.name === "w:fldChar") {
      const type = node.attrs["w:fldCharType"];
      if (type === "begin") depth += 1;
      else if (type === "end") depth = Math.max(0, depth - 1);
      return;
    }
    if (node.name === "w:fldSimple") {
      if (/\bPAGE\b/.test(node.attrs["w:instr"] ?? "")) pageField = true;
      return;
    }
    if (node.name === "w:instrText") {
      if (/\bPAGE\b/.test(node.text)) pageField = true;
      return;
    }
    if (node.name === "w:t") {
      if (depth === 0) text += node.text;
      return;
    }
    if (node.name === "w:tab" || node.name === "w:br") {
      if (depth === 0) text += " ";
      return;
    }
    for (const item of node.children) visit(item);
  };
  visit(paragraph);
  return { text, pageField };
}
