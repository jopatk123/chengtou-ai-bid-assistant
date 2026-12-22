import { test, expect } from "vitest";
import JSZip from "jszip";
import { inspectWord } from "../../apps/desktop/src/main/modules/export/word-quality";
import { attachPageBreaks } from "../../apps/desktop/src/main/modules/business/business-page-breaks";
import { mergeTechnicalAndBusinessDocx } from "../../apps/desktop/src/main/modules/business/full-book-merge";
async function word(body: string, styles = "") {
  const zip = new JSZip();
  zip.file(
    "word/document.xml",
    '<w:document xmlns:a="urn:a"><w:body>' + body + "</w:body></w:document>",
  );
  zip.file("word/styles.xml", "<w:styles>" + styles + "</w:styles>");
  return zip.generateAsync({ type: "nodebuffer" });
}
test("成品检查定位未解析图片、缺样式、长表和待复核项", async () => {
  const report = await inspectWord(
    await word(
      '<w:p><w:pStyle w:val="a"/><a:blip r:embed="r1"/><w:t>【待复核】</w:t></w:p><w:tbl>' +
        "<w:tr/>".repeat(10) +
        "</w:tbl>",
    ),
  );
  expect(report).toMatchObject({ tables: 1, images: 1, pages: null });
  expect(report.issues).toHaveLength(4);
});
test("合册导入重名样式并改写引用，旧快照不变", async () => {
  const style = '<w:style w:styleId="a"><w:name w:val="正文"/></w:style>';
  const a = await word("", style),
    b = await word('<w:p><w:pPr><w:pStyle w:val="a"/></w:pPr></w:p>', style);
  const merged = await mergeTechnicalAndBusinessDocx(a, b, false, true);
  expect((await inspectWord(merged)).issues).toEqual([]);
  for (const [buffer, expected] of [
    [merged, true],
    [await mergeTechnicalAndBusinessDocx(a, b), false],
  ] as const) {
    const zip = await JSZip.loadAsync(buffer);
    expect(
      (await zip.file("word/document.xml")!.async("string")).includes(
        "Business_a",
      ),
    ).toBe(expected);
  }
});
test("仅把孤立分页移到下一段，保留附件及签署文字", () => {
  const text = "<w:p><w:pPr></w:pPr><w:r><w:t>签章</w:t></w:r></w:p>";
  const br = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  const img = "<w:p><w:r><w:drawing/></w:r></w:p>";
  expect(attachPageBreaks(img + br + "<w:p></w:p>" + text)).toBe(
    img + text.replace("<w:pPr>", "<w:pPr><w:pageBreakBefore/>"),
  );
  expect(attachPageBreaks(text + br + img)).toBe(text + br + img);
});
