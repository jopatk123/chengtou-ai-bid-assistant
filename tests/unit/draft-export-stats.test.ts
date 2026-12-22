import JSZip from "jszip";
import { expect, test } from "vitest";
import { measureDraftExport } from "../../apps/desktop/src/main/modules/export/draft-export-stats";

async function docx(document: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("word/document.xml", document);
  zip.file(
    "word/header1.xml",
    "<w:hdr><w:p><w:r><w:t>页眉文字不计入</w:t></w:r></w:p></w:hdr>",
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

test("字数按段落统计，页眉不计入", async () => {
  const contents = await docx(
    "<w:document><w:body>" +
      "<w:p><w:r><w:t>技术标草稿</w:t></w:r></w:p>" +
      '<w:p><w:r><w:t xml:space="preserve">第 1 章 </w:t></w:r><w:r><w:t>概述</w:t></w:r></w:p>' +
      "<w:p><w:r><w:t>巡检记录按月归档，共 12 次。</w:t></w:r></w:p>" +
      "</w:body></w:document>",
  );
  expect(await measureDraftExport(contents)).toEqual({
    words: 5 + 5 + 11,
    placeholders: 0,
  });
});

test("待填写标记按出现次数统计，拆成多个文字块或放在表格里都算", async () => {
  const contents = await docx(
    "<w:document><w:body>" +
      "<w:p><w:r><w:t>【待填写】本章尚无采用的正文。</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>服务期限：【待</w:t></w:r><w:r><w:t>填写】</w:t></w:r></w:p>" +
      "<w:p><w:r><w:t>【待复核】旧正文未纳入本次草稿。</w:t></w:r></w:p>" +
      "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>【待填写】</w:t></w:r></w:p></w:tc></w:tr></w:tbl>" +
      "</w:body></w:document>",
  );
  expect((await measureDraftExport(contents)).placeholders).toBe(3);
});

test("缺少正文部件的包不能作为导出件统计", async () => {
  const zip = new JSZip();
  zip.file("word/styles.xml", "<w:styles/>");
  await expect(
    measureDraftExport(await zip.generateAsync({ type: "nodebuffer" })),
  ).rejects.toThrow("缺少正文部件");
});

test("缺图与正文占位分别计数，域缓存和待复核不算待填写", async () => {
  const contents = await docx(
    "<w:document><w:body><w:p><w:r><w:t>【待填写：图片无法导出】【待填写】【待复核】</w:t></w:r>" +
      '<w:fldSimple w:instr="TOC"><w:r><w:t>【待填写】</w:t></w:r></w:fldSimple></w:p></w:body></w:document>',
  );
  expect((await measureDraftExport(contents)).placeholders).toBe(2);
});
