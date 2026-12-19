import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

  it("合册时把商务附件图拷入技术包并改写 rId", async () => {
    const png = readFileSync(resolve("resources/brand/logo-mark.png"));
    const tech = await minimalDocx(
      `<w:p><w:r><w:t>技术章</w:t></w:r></w:p><w:sectPr/>`,
    );
    const bizZip = await JSZip.loadAsync(
      await minimalDocx(
        `<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rIdFill1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p><w:sectPr/>`,
      ),
    );
    bizZip.file("word/media/fill-1.png", png);
    bizZip.folder("word/_rels")?.file(
      "document.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdFill1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/fill-1.png"/>
</Relationships>`,
    );
    const techZip = await JSZip.loadAsync(tech);
    techZip.folder("word/_rels")?.file(
      "document.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    );
    const merged = await mergeTechnicalAndBusinessDocx(
      Buffer.from(await techZip.generateAsync({ type: "nodebuffer" })),
      Buffer.from(await bizZip.generateAsync({ type: "nodebuffer" })),
    );
    const out = await JSZip.loadAsync(merged);
    const doc = await out.file("word/document.xml")!.async("string");
    expect(doc).not.toContain('r:embed="rIdFill1"');
    expect(doc).toMatch(/r:embed="rId\d+"/);
    const rels = await out
      .file("word/_rels/document.xml.rels")!
      .async("string");
    expect(rels).toMatch(/fullbook-rId\d+\.png/);
    expect([...out.file(/word\/media\/fullbook-rId\d+\.png/)].length).toBe(1);
  });
});

it("新旧关系编号交叉时仍保持图片顺序、重复引用和绘图编号独立", async () => {
  const tech = await JSZip.loadAsync(
    await minimalDocx('<w:p><wp:docPr id="1"/></w:p>'),
  );
  const biz = await JSZip.loadAsync(
    await minimalDocx(
      '<w:p><wp:docPr id="1"/><a:blip r:embed="rId5"/><a:blip r:embed="rId2"/><a:blip r:embed="rId5"/></w:p>',
    ),
  );
  const path = "word/_rels/document.xml.rels";
  tech.file(
    path,
    '<Relationships><Relationship Id="rId1" Target="styles.xml"/></Relationships>',
  );
  biz.file(
    path,
    "<Relationships>" +
      [5, 2]
        .map(
          (n) =>
            `<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${n}.png"/>`,
        )
        .join("") +
      "</Relationships>",
  );
  for (const n of [5, 2]) biz.file(`word/media/${n}.png`, String(n));
  const out = await JSZip.loadAsync(
    await mergeTechnicalAndBusinessDocx(
      await tech.generateAsync({ type: "nodebuffer" }),
      await biz.generateAsync({ type: "nodebuffer" }),
    ),
  );
  const xml = await out.file("word/document.xml")!.async("string");
  expect(xml.match(/r:embed="[^"]+"/g)).toEqual([
    'r:embed="rId2"',
    'r:embed="rId3"',
    'r:embed="rId2"',
  ]);
  expect(xml).toContain('<wp:docPr id="2"/>');
  expect(await out.file("word/media/fullbook-rId2.png")!.async("string")).toBe(
    "5",
  );
  expect(await out.file("word/media/fullbook-rId3.png")!.async("string")).toBe(
    "2",
  );
});

it("合册只替换唯一的空白响应样表，保留已有答复和多张同名表", async () => {
  const table = (requirement: string, response: string) => {
    const row = (values: string[]) =>
      "<w:tr>" +
      values
        .map(
          (value) =>
            "<w:tc><w:p><w:r><w:t>" + value + "</w:t></w:r></w:p></w:tc>",
        )
        .join("") +
      "</w:tr>";
    return (
      "<w:tbl>" +
      row([
        "采购包",
        "品目号",
        "技术和服务要求",
        "投标响应",
        "是否偏离及说明",
      ]) +
      row(["*", "*-1", requirement, response, ""]) +
      "</w:tbl>"
    );
  };
  const source = table("【评审项1】要求", "答复");
  const blank = table("", "");
  async function merge(biz: string) {
    const doc = await mergeTechnicalAndBusinessDocx(
      await minimalDocx(source),
      await minimalDocx(biz),
    );
    return (await JSZip.loadAsync(doc))
      .file("word/document.xml")!
      .async("string");
  }
  expect(await merge(blank)).toContain("详见本册技术部分");
  for (const biz of [
    blank + blank,
    table("", "手填"),
    table("原有要求", ""),
    blank.replace("<w:p>", "<w:p><w:drawing/>"),
  ])
    expect(await merge(biz)).toContain(biz);
});
