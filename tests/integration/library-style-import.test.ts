import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { afterEach, beforeEach, expect, test } from "vitest";
import { BUILTIN_STYLE_TEMPLATES } from "../../apps/desktop/src/main/modules/library/builtin-style-templates";
import { importStyleTemplateFromFile } from "../../apps/desktop/src/main/modules/library/style-template-import";
import { saveLibraryStyleTemplate } from "../../apps/desktop/src/main/modules/library/style-templates";
import { buildStylePreviewDocx } from "../../apps/desktop/src/main/modules/template/style-preview-docx";

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "chengtou-style-import-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** 只含页面设置和页眉页脚的最小 Word 包。 */
async function minimalDocx(headerText: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "word/document.xml",
    `<w:document ${NS}><w:body><w:sectPr>` +
      '<w:headerReference w:type="default" r:id="rId1"/>' +
      '<w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>' +
      "</w:sectPr></w:body></w:document>",
  );
  zip.file(
    "word/_rels/document.xml.rels",
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Target="header1.xml"/></Relationships>',
  );
  zip.file(
    "word/header1.xml",
    `<w:hdr ${NS}><w:p><w:r><w:t>${headerText}</w:t></w:r></w:p></w:hdr>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

test("读出的草稿与原模板一致，可直接保存为自定义模板", async () => {
  const path = join(folder, "政府采购格式.docx");
  writeFileSync(
    path,
    await buildStylePreviewDocx(BUILTIN_STYLE_TEMPLATES[1].config),
  );

  const result = await importStyleTemplateFromFile(path);
  expect(result).toEqual({
    status: "ready",
    draft: {
      name: "政府采购格式",
      config: BUILTIN_STYLE_TEMPLATES[1].config,
    },
    missing: [],
  });
  if (result.status !== "ready") return;

  const saved = saveLibraryStyleTemplate(
    join(folder, "library", "library.db"),
    { style: result.draft },
  );
  expect(saved).toMatchObject({
    status: "saved",
    style: { name: "政府采购格式" },
  });
});

test("文件读不出来或包内没有 Word 正文时给出原因", async () => {
  expect(
    await importStyleTemplateFromFile(join(folder, "不存在.docx")),
  ).toEqual({ status: "unsupported", reason: "unreadable" });

  const text = join(folder, "文本.docx");
  writeFileSync(text, "这不是 Word 文档");
  expect(await importStyleTemplateFromFile(text)).toEqual({
    status: "unsupported",
    reason: "unreadable",
  });

  const zip = new JSZip();
  zip.file("word/media/image1.png", "x");
  const images = join(folder, "图片包.docx");
  writeFileSync(images, await zip.generateAsync({ type: "nodebuffer" }));
  expect(await importStyleTemplateFromFile(images)).toEqual({
    status: "unsupported",
    reason: "not_word",
  });
});

test("页眉文字超过字段上限时截断并提示，文件名空白时用默认名称", async () => {
  const path = join(folder, "  .docx");
  writeFileSync(path, await minimalDocx("页".repeat(600)));

  const result = await importStyleTemplateFromFile(path);
  if (result.status !== "ready") throw new Error("应能读出草稿");
  expect(result.draft.name).toBe("导入的样式模板");
  expect(result.draft.config.header.text).toBe("页".repeat(500));
  expect(result.missing).toContain("页眉文字超过 500 字，已截断");
  expect(
    saveLibraryStyleTemplate(join(folder, "library", "library.db"), {
      style: result.draft,
    }),
  ).toMatchObject({ status: "saved" });
});

test("损坏的 Word 部件不能误导入为默认版式", async () => {
  const path = join(folder, "损坏.docx");
  for (const part of [
    "word/document.xml",
    "word/styles.xml",
    "word/header1.xml",
  ]) {
    const zip = await JSZip.loadAsync(await minimalDocx("测试"));
    zip.file(part, "<w:document><w:body></w:document>");
    writeFileSync(path, await zip.generateAsync({ type: "nodebuffer" }));
    expect(await importStyleTemplateFromFile(path)).toEqual({
      status: "unsupported",
      reason: "unreadable",
    });
  }
});

test("截断超长页眉时不拆开扩展汉字，预览仍能生成", async () => {
  const path = join(folder, "扩展汉字.docx");
  writeFileSync(path, await minimalDocx("字".repeat(499) + "𠮷"));
  const imported = await importStyleTemplateFromFile(path);
  if (imported.status !== "ready") throw new Error("应能导入");
  expect(imported.draft.config.header.text).toBe("字".repeat(499));
  await expect(
    buildStylePreviewDocx(imported.draft.config),
  ).resolves.toBeInstanceOf(Buffer);
});
