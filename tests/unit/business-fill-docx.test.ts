import { expect, test } from "vitest";
import {
  documentBlockRanges,
  escapeWordText,
} from "../../apps/desktop/src/main/modules/business/business-fill-docx";

const body = (inner: string) =>
  `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${inner}</w:body></w:document>`;

test("顶层段落与表格按文档顺序编号，表格里的嵌套段落不另成块", () => {
  const xml = body(
    "<w:p><w:r><w:t>投标文件</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>项目编号：</w:t></w:r></w:p>" +
      "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>姓名</w:t></w:r></w:p></w:tc></w:tr></w:tbl>" +
      "<w:p><w:pPr/><w:r><w:t>投标函</w:t></w:r></w:p>",
  );
  const ranges = documentBlockRanges(xml);
  expect(ranges.map((item) => item.kind)).toEqual([
    "paragraph",
    "paragraph",
    "table",
    "paragraph",
  ]);
  expect(ranges.map((item) => item.ordinal)).toEqual([0, 1, 2, 3]);
  // 段落的插入点在自身的 </w:p> 之前，表格没有可插入的段落位置。
  expect(xml.slice(ranges[1].insertAt)).toContain("</w:p>");
  expect(
    xml.slice(ranges[1].start, ranges[1].insertAt).endsWith("</w:r>"),
  ).toBe(true);
  expect(ranges.every((item) => item.end > item.start)).toBe(true);
});

test("自闭合段落与不闭合标签", () => {
  expect(documentBlockRanges(body("<w:p/><w:p><w:r/></w:p>"))).toHaveLength(2);
  expect(() => documentBlockRanges(body("<w:p><w:r/>"))).toThrow(/不闭合/);
  expect(() => documentBlockRanges("<w:document/>")).toThrow(/w:body/);
});

test("值按纯文本转义，不解释 WordML 标记", () => {
  expect(escapeWordText("A & <B> \"C\" 'D'")).toBe(
    "A &amp; &lt;B&gt; &quot;C&quot; &apos;D&apos;",
  );
});
