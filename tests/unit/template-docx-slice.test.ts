import { expect, test } from "vitest";
import JSZip from "jszip";
import { extractBlocks } from "../../apps/desktop/src/main/infra/content/docx-blocks";
import {
  findBidFormatRange,
  sliceDocxByBlocks,
} from "../../apps/desktop/src/main/modules/template/template-docx-slice";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

async function makeDocx(body: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<w:document xmlns:w="${W}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`,
  );
  return Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
}

function p(text: string, heading = false) {
  const style = heading ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : "";
  return `<w:p>${style}<w:r><w:t>${text}</w:t></w:r></w:p>`;
}

test("识别投标文件格式章并切出后续块", async () => {
  const blank = await makeDocx(
    p("第一章 邀请") +
      p("正文甲") +
      p("第七章 投标文件格式", true) +
      p("一、投标函") +
      p("项目名称："),
  );
  const blocks = await extractBlocks(blank);
  const range = findBidFormatRange(blocks);
  expect(range).toMatchObject({
    startBlock: 2,
    endBlock: 5,
    title: "第七章 投标文件格式",
  });
  const sliced = await sliceDocxByBlocks(
    blank,
    range!.startBlock,
    range!.endBlock,
  );
  const next = await extractBlocks(sliced);
  expect(next.map((block) => block.text)).toEqual([
    "第七章 投标文件格式",
    "一、投标函",
    "项目名称：",
  ]);
});

test("找不到格式章时返回 null", async () => {
  const blank = await makeDocx(p("只有技术要求", true) + p("正文"));
  expect(findBidFormatRange(await extractBlocks(blank))).toBeNull();
});

test("目录里的第七章带页码时仍切正文标题", async () => {
  const blank = await makeDocx(
    p("第七章 投标文件格式\t52") +
      p("前面章节正文") +
      p("第七章 投标文件格式", true) +
      p("一、投标函"),
  );
  const blocks = await extractBlocks(blank);
  const range = findBidFormatRange(blocks);
  expect(range?.startBlock).toBe(2);
  expect(range?.title).toBe("第七章 投标文件格式");
  const sliced = await extractBlocks(
    await sliceDocxByBlocks(blank, range!.startBlock, range!.endBlock),
  );
  expect(sliced.map((block) => block.text)).toEqual([
    "第七章 投标文件格式",
    "一、投标函",
  ]);
});
