import { expect, test } from "vitest";
import JSZip from "jszip";
import { mergeTechnicalAndBusinessDocx } from "../../apps/desktop/src/main/modules/business/full-book-merge";
import { matchItemPrices } from "../../apps/desktop/src/main/modules/business/item-prices";
import { expandPersonnelTable } from "../../apps/desktop/src/main/modules/business/personnel";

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

test("服务标合册仍把商务接到技术稿后面，不改成施工组织设计注入", async () => {
  const technical = await minimalDocx(
    `<w:p><w:r><w:t>技术章</w:t></w:r></w:p><w:sectPr/>`,
  );
  const business = await minimalDocx(
    `<w:p><w:r><w:t>商务章</w:t></w:r></w:p><w:sectPr/>`,
  );
  const doc = await (
    await JSZip.loadAsync(
      await mergeTechnicalAndBusinessDocx(technical, business),
    )
  )
    .file("word/document.xml")!
    .async("string");
  expect(doc).toContain("以下为商务底稿");
  expect(doc.indexOf("技术章")).toBeLessThan(doc.indexOf("商务章"));
});

test("服务三项报价仍按名称对位，数量必须为 1", () => {
  const items = [
    { name: "雷达监测站数据服务", quantity: "1", amount: 100 },
    { name: "高点视频监控数据服务", quantity: "1", amount: 200 },
    { name: "感知数据综合平台搭建技术服务", quantity: "1", amount: 300 },
  ];
  expect(
    matchItemPrices(
      [
        "雷达监测站数据服务",
        "高点视频监控数据服务",
        "感知数据综合平台搭建技术服务",
      ],
      items,
      600,
    ),
  ).toEqual(["1.00", "2.00", "3.00", "6.00"]);
});

test("服务人员七列表仍按省略号行扩展", () => {
  const rows = [
    [
      "序号",
      "姓名",
      "性别",
      "专业",
      "工作经历（含年限）",
      "资质证书",
      "拟在本项目中分担的任务",
    ],
    ["…", "", "", "", "", "", ""],
  ];
  const xml =
    '<w:tbl><w:tr></w:tr><w:tr w14:paraId="ABC"><w:t>…</w:t></w:tr></w:tbl>';
  expect(expandPersonnelTable(xml, rows, 3)).toContain("<w:t>3</w:t>");
});
