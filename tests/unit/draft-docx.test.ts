import type { TechnicalDraftSnapshot } from "@chengtou/contracts";
import { expect, test } from "vitest";
import JSZip from "jszip";
import { buildTechnicalDraftDocx } from "../../apps/desktop/src/main/draft-docx";

const fixture: TechnicalDraftSnapshot = {
  format: "technical-draft-v1",
  projectName: "测试 <A&B>",
  scopeVersion: 2,
  outlineConfirmationId: "outline-test",
  factConfirmationId: "fact-test",
  chapters: [
    {
      id: "chapter-1",
      title: "拟响应章节",
      status: "ready",
      adoptedId: "adopted-test",
      paragraphs: ["第一行 <核对>", "下一段\n换行"],
      source: {
        fileId: "test",
        generation: 1,
        ordinal: 2,
        row: 3,
        label: "样例 · 块 2 · 行 3",
      },
    },
    { id: "chapter-2", title: "尚未修改", status: "stale" },
  ],
};

test("草稿包包含原生段落和标题，转义纯文本，标出待复核而不泄露旧正文", async () => {
  const buffer = await buildTechnicalDraftDocx(fixture);
  expect(await buildTechnicalDraftDocx(fixture)).toEqual(buffer);
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  expect(Object.keys(zip.files).sort()).toEqual([
    "[Content_Types].xml",
    "_rels/.rels",
    "word/_rels/document.xml.rels",
    "word/document.xml",
    "word/styles.xml",
  ]);
  const document = await zip.file("word/document.xml")!.async("string");
  expect(document).toContain('<w:pStyle w:val="Heading1"/>');
  expect(document).toContain("测试 &lt;A&amp;B&gt;");
  expect(document).toContain("第一行 &lt;核对&gt;");
  expect(document).toContain("<w:br/>");
  expect(document).toContain("【待复核】旧正文未纳入本次草稿。");
  expect(document).not.toContain("<核对>");
  expect(document).not.toContain('TargetMode="External"');
});

test("拒绝无法写入 XML 的字符，而非输出损坏的 DOCX", async () => {
  await expect(
    buildTechnicalDraftDocx({
      ...fixture,
      projectName: "非法" + String.fromCharCode(1),
    }),
  ).rejects.toThrow("无法写入 Word");
});
