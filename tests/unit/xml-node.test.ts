import { expect, test } from "vitest";
import {
  attr,
  child,
  children,
  descendants,
  parseXml,
  wordParagraphText,
} from "../../apps/desktop/src/main/infra/openxml/xml-node";

test("解析声明、元素、属性、嵌套与自闭合标签", () => {
  const root = parseXml(
    '<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="urn:w">' +
      '<w:style w:type="paragraph" w:default="1"><w:name w:val="Normal"/>' +
      '<w:pPr><w:jc w:val="both"/></w:pPr></w:style></w:styles>',
  );
  expect(root.children.map((node) => node.name)).toEqual(["w:styles"]);
  const styles = child(root, "w:styles");
  const [style] = children(styles, "w:style");
  expect(attr(style, "w:type")).toBe("paragraph");
  expect(attr(style, "w:missing")).toBeUndefined();
  expect(child(child(style, "w:pPr"), "w:jc")?.attrs["w:val"]).toBe("both");
  expect(descendants(root, "w:jc")).toHaveLength(1);
  expect(children(styles, "w:style")).toHaveLength(1);
});

test("属性值里的斜杠、尖括号和引号不影响解析", () => {
  const root = parseXml(`<a x="a/" y="1 > 2" z='q"q'><b/></a>`);
  const element = child(root, "a");
  expect(element?.attrs).toEqual({ x: "a/", y: "1 > 2", z: 'q"q' });
  expect(element?.children.map((node) => node.name)).toEqual(["b"]);
});

test("实体与数字字符引用被还原，空属性视为未设置", () => {
  const root = parseXml(
    `<w:t b="">a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos; &#65;&#x4e2d;</w:t>`,
  );
  expect(child(root, "w:t")?.text).toBe(`a & b <c> "d" 'e' A中`);
  expect(attr(child(root, "w:t"), "b")).toBeUndefined();
});

test("段落文字跳过域结果并识别 PAGE 域", () => {
  const paragraph = parseXml(
    "<w:p>" +
      '<w:r><w:t xml:space="preserve">第 </w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      "<w:r><w:t>7</w:t></w:r>" +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      "<w:r><w:t> 页</w:t></w:r>" +
      "</w:p>",
  ).children[0];
  expect(wordParagraphText(paragraph)).toEqual({
    text: "第  页",
    pageField: true,
  });
});

test("简单域按域结果处理，制表符和换行记为空格", () => {
  const paragraph = parseXml(
    '<w:p><w:fldSimple w:instr=" PAGE "><w:r><w:t>3</w:t></w:r></w:fldSimple>' +
      "<w:r><w:tab/><w:t>尾</w:t><w:br/><w:t>行</w:t></w:r></w:p>",
  ).children[0];
  expect(wordParagraphText(paragraph)).toEqual({
    text: " 尾 行",
    pageField: true,
  });
});

test("其他页数域不算页码", () => {
  const paragraph = parseXml(
    "<w:p><w:r><w:instrText> NUMPAGES </w:instrText></w:r>" +
      "<w:r><w:instrText> SECTIONPAGES \\* MERGEFORMAT </w:instrText></w:r></w:p>",
  ).children[0];
  expect(wordParagraphText(paragraph)).toEqual({
    text: "",
    pageField: false,
  });
});

test("按命名空间识别别名，忽略注释中的伪标签，保留 CDATA", () => {
  const xml =
    '<x:document xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><!-- <x:p/> --><x:p x:val="1"><x:t><![CDATA[A & B]]></x:t></x:p></x:document>';
  const paragraphs = descendants(parseXml(xml), "w:p");
  expect(paragraphs).toHaveLength(1);
  expect(attr(paragraphs[0], "w:val")).toBe("1");
  expect(wordParagraphText(paragraphs[0]).text).toBe("A & B");
});
