import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { renderFullBook } from "../../apps/desktop/src/main/modules/business/full-book-snapshot";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { mergeTechnicalAndBusinessDocx } from "../../apps/desktop/src/main/modules/business/full-book-merge";
import {
  buildConstructionFormatDocx,
  CONSTRUCTION_TECHNICAL_PLACEHOLDER,
} from "../../apps/desktop/src/main/modules/template/construction-format-docx";

async function minimalDocx(
  bodyInner: string,
  stylesXml?: string,
): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  ${stylesXml ? `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` : ""}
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
  if (stylesXml)
    zip
      .folder("word")
      ?.file(
        "styles.xml",
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${stylesXml}</w:styles>`,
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

  it("合册拷图时关系 Target 扩展名只允许图片类型", async () => {
    const png = readFileSync(resolve("resources/brand/logo-mark.png"));
    const evil = "media/x.png&quot;foo";
    const tech = await minimalDocx(
      `<w:p><w:r><w:t>技术章</w:t></w:r></w:p><w:sectPr/>`,
    );
    const bizZip = await JSZip.loadAsync(
      await minimalDocx(
        `<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rIdFill1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p><w:sectPr/>`,
      ),
    );
    bizZip.file("word/" + evil, png);
    bizZip.folder("word/_rels")?.file(
      "document.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdFill1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${evil}"/>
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
    const rels = await (
      await JSZip.loadAsync(merged)
    )
      .file("word/_rels/document.xml.rels")!
      .async("string");
    expect(rels).toMatch(/fullbook-rId\d+\.bin/);
    expect(rels).not.toContain("&quot;foo");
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

it("施工合册把技术正文写入施工组织设计而不是接到商务底稿后面", async () => {
  const p = (text: string) =>
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const technical = await minimalDocx(
    `<w:p><w:r><w:t>投标文件</w:t></w:r></w:p>` +
      p("1. 基坑专项方案") +
      `<w:p><w:r><w:t>一、编制说明</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>针对晋江五里园基坑 9.25 米编制。</w:t></w:r></w:p><w:sectPr/>`,
  );
  const business = await minimalDocx(
    p("一、投标函") +
      `<w:p><w:r><w:t>致：晋江永佳置业有限公司</w:t></w:r></w:p>` +
      p("九、施工组织设计") +
      `<w:p><w:r><w:t>${CONSTRUCTION_TECHNICAL_PLACEHOLDER}</w:t></w:r></w:p>` +
      p("八、资格审查资料") +
      `<w:sectPr/>`,
  );
  const doc = await (
    await JSZip.loadAsync(
      await mergeTechnicalAndBusinessDocx(
        technical,
        business,
        false,
        false,
        "construction",
      ),
    )
  )
    .file("word/document.xml")!
    .async("string");
  expect(doc).not.toContain("以下为商务底稿");
  expect(doc).not.toContain(CONSTRUCTION_TECHNICAL_PLACEHOLDER);
  expect(doc.indexOf("一、投标函")).toBeLessThan(doc.indexOf("基坑专项方案"));
  expect(doc.indexOf("基坑专项方案")).toBeLessThan(
    doc.indexOf("八、资格审查资料"),
  );
  expect(doc).not.toContain("投标文件");
  expect(doc).toMatch(/<w:pStyle w:val="Heading1"\/>[\s\S]{0,80}一、投标函/);
  expect(doc).toMatch(/<w:pStyle w:val="Heading2"\/>[\s\S]{0,80}基坑专项方案/);
  expect(doc).toMatch(/<w:pStyle w:val="Heading3"\/>[\s\S]{0,80}一、编制说明/);
});

it("施工合册合入样式时不把第八章骨架标题改成技术稿样式名", async () => {
  const p = (style: string, text: string) =>
    `<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const style = (id: string) =>
    `<w:style w:styleId="${id}"><w:name w:val="${id}"/></w:style>`;
  const technical = await minimalDocx(
    p("Heading1", "1. 基坑专项方案") + "<w:sectPr/>",
    style("Heading1") + style("Heading2"),
  );
  const business = await minimalDocx(
    p("Heading1", "九、施工组织设计") +
      `<w:p><w:r><w:t>${CONSTRUCTION_TECHNICAL_PLACEHOLDER}</w:t></w:r></w:p>` +
      "<w:sectPr/>",
    style("Heading1") + style("Heading2"),
  );
  const doc = await (
    await JSZip.loadAsync(
      await mergeTechnicalAndBusinessDocx(
        technical,
        business,
        false,
        true,
        "construction",
      ),
    )
  )
    .file("word/document.xml")!
    .async("string");
  expect(doc).toMatch(
    /<w:pStyle w:val="Heading1"\/>[\s\S]{0,80}九、施工组织设计/,
  );
  expect(doc).toMatch(
    /<w:pStyle w:val="Business_Heading2"\/>[\s\S]{0,80}基坑专项方案/,
  );
});

it("施工合册保留技术评分表，只丢掉偏离表和评分索引表", async () => {
  const p = (text: string) =>
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const technical = await minimalDocx(
    p("1. 进度计划") +
      `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>作业人数</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>12</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
      `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>偏离表</w:t></w:r></w:p>` +
      `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>偏离表</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
      `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>评分索引表</w:t></w:r></w:p>` +
      `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>评分索引表</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:sectPr/>`,
  );
  const business = await minimalDocx(
    p("九、施工组织设计") +
      `<w:p><w:r><w:t>${CONSTRUCTION_TECHNICAL_PLACEHOLDER}</w:t></w:r></w:p><w:sectPr/>`,
  );
  const doc = await (
    await JSZip.loadAsync(
      await mergeTechnicalAndBusinessDocx(
        technical,
        business,
        false,
        false,
        "construction",
      ),
    )
  )
    .file("word/document.xml")!
    .async("string");
  expect(doc).toContain("进度计划");
  expect(doc).toContain("作业人数");
  expect(doc).not.toContain("偏离表");
  expect(doc).not.toContain("评分索引表");
});

it("施工合册不把待填写资格审查章和规则表注入施工组织设计", async () => {
  const p = (text: string) =>
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const technical = await minimalDocx(
    p("1. 基坑专项方案") +
      `<w:p><w:r><w:t>针对晋江五里园基坑编制。</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>偏离表</w:t></w:r></w:p>` +
      `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>偏离表</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
      `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>评分索引表</w:t></w:r></w:p>` +
      p("14. 近年完成的房屋建筑工程") +
      `<w:p><w:r><w:t>【待填写】本章尚无采用的正文。</w:t></w:r></w:p><w:sectPr/>`,
  );
  const business = await minimalDocx(
    p("九、施工组织设计") +
      `<w:p><w:r><w:t>${CONSTRUCTION_TECHNICAL_PLACEHOLDER}</w:t></w:r></w:p><w:sectPr/>`,
  );
  const doc = await (
    await JSZip.loadAsync(
      await mergeTechnicalAndBusinessDocx(
        technical,
        business,
        false,
        false,
        "construction",
      ),
    )
  )
    .file("word/document.xml")!
    .async("string");
  expect(doc).toContain("基坑专项方案");
  expect(doc).not.toContain("近年完成");
  expect(doc).not.toContain("【待填写】");
  expect(doc).not.toContain("偏离表");
  expect(doc).not.toContain("评分索引表");
});

it("施工合册保留带待填写标记的评分章，只丢掉资格审查空章", async () => {
  const p = (text: string) =>
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const technical = await minimalDocx(
    p("1. 基坑专项方案") +
      `<w:p><w:r><w:t>针对晋江五里园基坑编制，作业人数【待填写】后落实。</w:t></w:r></w:p>` +
      p("14. 近年完成的房屋建筑工程") +
      `<w:p><w:r><w:t>【待填写】本章尚无采用的正文。</w:t></w:r></w:p><w:sectPr/>`,
  );
  const business = await minimalDocx(
    p("九、施工组织设计") +
      `<w:p><w:r><w:t>${CONSTRUCTION_TECHNICAL_PLACEHOLDER}</w:t></w:r></w:p><w:sectPr/>`,
  );
  const doc = await (
    await JSZip.loadAsync(
      await mergeTechnicalAndBusinessDocx(
        technical,
        business,
        false,
        false,
        "construction",
      ),
    )
  )
    .file("word/document.xml")!
    .async("string");
  expect(doc).toContain("基坑专项方案");
  expect(doc).toContain("作业人数【待填写】后落实");
  expect(doc).not.toContain("近年完成");
  expect(doc).not.toContain("本章尚无采用的正文");
});

it("施工合册只重映射技术配图，保留商务原图关系", async () => {
  const p = (text: string) =>
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const drawing = (id: string) =>
    `<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  const rels = (id: string, file: string) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${file}"/>
</Relationships>`;
  const techZip = await JSZip.loadAsync(
    await minimalDocx(p("1. 专项方案") + drawing("rIdTech") + "<w:sectPr/>"),
  );
  techZip.file("word/media/tech.png", "TECH");
  techZip
    .folder("word/_rels")
    ?.file("document.xml.rels", rels("rIdTech", "tech.png"));
  const bizZip = await JSZip.loadAsync(
    await minimalDocx(
      p("一、投标函") +
        drawing("rIdFill1") +
        p("九、施工组织设计") +
        `<w:p><w:r><w:t>${CONSTRUCTION_TECHNICAL_PLACEHOLDER}</w:t></w:r></w:p><w:sectPr/>`,
    ),
  );
  bizZip.file("word/media/fill-1.png", "BIZ");
  bizZip
    .folder("word/_rels")
    ?.file("document.xml.rels", rels("rIdFill1", "fill-1.png"));
  const out = await JSZip.loadAsync(
    await mergeTechnicalAndBusinessDocx(
      Buffer.from(await techZip.generateAsync({ type: "nodebuffer" })),
      Buffer.from(await bizZip.generateAsync({ type: "nodebuffer" })),
      false,
      false,
      "construction",
    ),
  );
  const doc = await out.file("word/document.xml")!.async("string");
  expect(doc).toContain('r:embed="rIdFill1"');
  expect(doc).not.toContain('r:embed="rIdTech"');
  expect(doc).toMatch(/r:embed="rId\d+"/);
  expect(await out.file("word/media/fill-1.png")!.async("string")).toBe("BIZ");
});

it("重导施工合册仅使用快照中的报价，项目数据库离线时也能还原清单", async () => {
  const folder = mkdtempSync(resolve(tmpdir(), "bid-boq-"));
  try {
    const blank = await buildConstructionFormatDocx();
    mkdirSync(resolve(folder, "template/v1"), { recursive: true });
    writeFileSync(resolve(folder, "template/v1/blank.docx"), blank);
    const technical = await minimalDocx(
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. 基坑专项方案</w:t></w:r></w:p><w:p><w:r><w:t>开挖说明</w:t></w:r></w:p><w:sectPr/>',
    );
    const snapshot = {
      version: 1,
      blankSha256: createHash("sha256").update(blank).digest("hex"),
      chapters: [],
      fields: [],
      staleIds: [],
    };
    const file = await renderFullBook(
      folder,
      technical,
      {
        ...snapshot,
        boqItems: [
          { name: "基坑挖土方", spec: "010101001001", amountFen: 12345 },
          { name: "税金", amountFen: 1000 },
        ],
      },
      false,
      "construction",
    );
    const xml = await (
      await JSZip.loadAsync(file)
    )
      .file("word/document.xml")!
      .async("string");
    expect(xml).toContain("基坑挖土方");
    expect(xml).toContain("133.45");
    const legacy = await renderFullBook(
      folder,
      technical,
      snapshot,
      false,
      "construction",
    );
    expect(
      await (
        await JSZip.loadAsync(legacy)
      )
        .file("word/document.xml")!
        .async("string"),
    ).toContain("明细见招标平台已标价工程量清单");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
