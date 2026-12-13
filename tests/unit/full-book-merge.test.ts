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
