import { SaxesParser } from "saxes";

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  /** 直接包含的文字内容。 */
  text: string;
  children: XmlNode[];
}

const namespaces = {
  w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  mc: "http://schemas.openxmlformats.org/markup-compatibility/2006",
};

/** 同一 WordML 命名空间可以使用不同的前缀。 */
function qualifiedName(node: { name: string; uri: string; local: string }) {
  switch (node.uri) {
    case namespaces.w:
    case "http://purl.oclc.org/ooxml/wordprocessingml/main":
      return "w:" + node.local;
    case namespaces.r:
    case "http://purl.oclc.org/ooxml/officeDocument/relationships":
      return "r:" + node.local;
    case namespaces.mc:
      return "mc:" + node.local;
    case "http://schemas.openxmlformats.org/package/2006/relationships":
      return node.local;
    default:
      return node.name;
  }
}

/** 缺省部件传空串；存在的部件必须是完整的 XML，不能从截断数据中猜测版式。 */
export function parseXml(source: string): XmlNode {
  const root: XmlNode = {
    name: "#document",
    attrs: {},
    text: "",
    children: [],
  };
  if (!source) return root;
  const stack = [root];
  const parser = new SaxesParser({
    xmlns: true,
    additionalNamespaces: namespaces,
  });
  parser.on("opentag", (tag) => {
    const attrs: Record<string, string> = Object.create(null);
    for (const item of Object.values(tag.attributes))
      attrs[qualifiedName(item)] = item.value;
    const node: XmlNode = {
      name: qualifiedName(tag),
      attrs,
      text: "",
      children: [],
    };
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  });
  parser.on("closetag", () => {
    const node = stack.pop()!;
    // 同一文本框常同时保存新版绘图和兼容表示，不能把两份文字都读进页脚。
    if (node.name === "mc:AlternateContent") {
      const chosen = child(node, "mc:Choice") ?? child(node, "mc:Fallback");
      node.children = chosen?.children ?? [];
    }
  });
  const append = (text: string) => {
    stack[stack.length - 1].text += text;
  };
  parser.on("text", append);
  parser.on("cdata", append);
  parser.write(source).close();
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
export function wordParagraphText(
  paragraph: XmlNode,
  fieldText: (code: string) => string = () => "",
): WordParagraphText {
  let text = "";
  let pageField = false;
  const fields: string[] = [];
  function addField(instruction: string) {
    const code = instruction.trim().split(/\s+/, 1)[0].toUpperCase();
    if (code === "PAGE") pageField = true;
    text += fieldText(code);
  }
  const visit = (node: XmlNode) => {
    // 文本框内的嵌套段落会被调用方单独遍历。
    if (node !== paragraph && node.name === "w:p") return;
    if (node.name === "w:fldChar") {
      const type = node.attrs["w:fldCharType"];
      if (type === "begin") fields.push("");
      if (type === "end" && fields.length) {
        const instruction = fields.pop()!;
        if (!fields.length) addField(instruction);
      }
      return;
    }
    if (node.name === "w:fldSimple") {
      if (!fields.length) addField(node.attrs["w:instr"] ?? "");
      return;
    }
    if (node.name === "w:instrText") {
      if (fields.length) fields[fields.length - 1] += node.text;
      else addField(node.text);
      return;
    }
    if (node.name === "w:t") {
      if (!fields.length) text += node.text;
      return;
    }
    if (node.name === "w:tab" || node.name === "w:br") {
      if (!fields.length) text += " ";
      return;
    }
    for (const item of node.children) visit(item);
  };
  visit(paragraph);
  return { text, pageField };
}
