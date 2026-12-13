import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { mergeTechnicalAndBusinessDocx } from "../../apps/desktop/src/main/modules/business/full-book-merge";

async function minimalDocx(bodyInner: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
  );
  zip.folder("_rels")?.file(
    ".rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.folder("word")?.file(
    "document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyInner}</w:body>
</w:document>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

describe("mergeTechnicalAndBusinessDocx", () => {
  it("保留目录分节后的技术和商务正文、字面量及扩展命名空间", async () => {
    const section = "<w:p><w:pPr><w:sectPr><w:type/></w:sectPr></w:pPr></w:p>";
    const tech = await minimalDocx(section + "<w:p>技术正文</w:p><w:sectPr/>");
    const biz = await JSZip.loadAsync(
      await minimalDocx(
        section + '<w:p w14:paraId="12345678">商务$&amp;正文</w:p><w:sectPr/>',
      ),
    );
    const original = await biz.file("word/document.xml")!.async("string");
    biz.file(
      "word/document.xml",
      original.replace("<w:document ", '<w:document xmlns:w14="urn:word14" '),
    );
    const merged = await mergeTechnicalAndBusinessDocx(
      tech,
      await biz.generateAsync({ type: "nodebuffer" }),
    );
    const doc = await (
      await JSZip.loadAsync(merged)
    )
      .file("word/document.xml")!
      .async("string");
    expect(doc).toContain('xmlns:w14="urn:word14"');
    expect(doc).toMatch(/技术正文.*商务\$&amp;正文.*<w:sectPr\/>/s);
    expect(doc.split(section)).toHaveLength(3);
  });

  it("把商务正文接到技术稿 sectPr 之前", async () => {
    const technical = await minimalDocx(
      `<w:p><w:r><w:t>技术章</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>`,
    );
    const business = await minimalDocx(
      `<w:p><w:r><w:t>商务章</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>`,
    );
    const merged = await mergeTechnicalAndBusinessDocx(technical, business);
    const zip = await JSZip.loadAsync(merged);
    const doc = await zip.file("word/document.xml")!.async("string");
    expect(doc.indexOf("技术章")).toBeLessThan(doc.indexOf("商务章"));
    expect(doc).toContain("以下为商务底稿");
    expect(doc).toContain("<w:sectPr>");
    expect(doc.match(/<w:sectPr>/g)?.length).toBe(1);
  });
});
