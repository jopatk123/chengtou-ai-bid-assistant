import JSZip from "jszip";
import { expect, test } from "vitest";
import { BUILTIN_STYLE_TEMPLATES } from "../../apps/desktop/src/main/modules/library/builtin-style-templates";
import { buildStylePreviewDocx } from "../../apps/desktop/src/main/modules/template/style-preview-docx";

const base = structuredClone(BUILTIN_STYLE_TEMPLATES[0].config);

async function parts(config = base) {
  const zip = await JSZip.loadAsync(await buildStylePreviewDocx(config));
  const read = async (name: string) =>
    (await zip.file(name)?.async("string")) ?? null;
  return {
    names: Object.keys(zip.files).sort(),
    document: (await read("word/document.xml"))!,
    relations: (await read("word/_rels/document.xml.rels"))!,
    styles: (await read("word/styles.xml"))!,
    header: await read("word/header1.xml"),
    footer: await read("word/footer1.xml"),
  };
}

test("预览包含正文、三级标题、表格、样式与页脚页码", async () => {
  const { names, document, relations, styles, header, footer } = await parts();
  expect(names).toEqual([
    "[Content_Types].xml",
    "_rels/.rels",
    "word/_rels/document.xml.rels",
    "word/document.xml",
    "word/footer1.xml",
    "word/styles.xml",
  ]);
  expect(document).toContain('<w:pStyle w:val="Heading1"/>');
  expect(document).toContain('<w:pStyle w:val="Heading2"/>');
  expect(document).toContain('<w:pStyle w:val="Heading3"/>');
  expect(document).toContain("<w:tbl>");
  expect(document).toContain('<w:tblW w:w="8312" w:type="dxa"/>');
  expect(document).toContain(
    '<w:footerReference w:type="default" r:id="rId2"/>',
  );
  expect(relations).toContain(
    'Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"',
  );
  expect(styles).toContain('w:eastAsia="宋体"');
  expect(header).toBeNull();
  expect(footer).toContain("PAGE");
});

test("页眉和页脚文字生成独立部件，表格宽度跟随版心", async () => {
  const { names, document, relations, header, footer } = await parts({
    ...base,
    page: { ...base.page, size: "B5", orientation: "landscape" },
    header: { text: "项目名称", align: "center" },
    footer: { text: "第 X 页", align: "right" },
  });
  expect(names).toContain("word/header1.xml");
  expect(header).toContain("项目名称");
  expect(footer).toContain("第 X 页");
  expect(document).toContain(
    '<w:headerReference w:type="default" r:id="rId2"/>',
  );
  expect(document).toContain(
    '<w:footerReference w:type="default" r:id="rId3"/>',
  );
  expect(relations).toContain(
    'Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"',
  );
  expect(relations).toContain(
    'Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"',
  );
  expect(document).toContain('<w:tblW w:w="10579" w:type="dxa"/>');
});

test("同一配置生成的预览字节完全相同", async () => {
  const first = await buildStylePreviewDocx(base);
  const second = await buildStylePreviewDocx(structuredClone(base));
  expect(first.equals(second)).toBe(true);
});
