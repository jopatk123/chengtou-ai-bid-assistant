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

test("保留正文的行内格式、编号和原生可编辑表格", async () => {
  const chapter = fixture.chapters[0];
  if (chapter.status !== "ready") throw new Error("测试章节尚未采用");
  const html = [
    '<p id="intro">执行 <em><strong>巡检</strong></em> &amp; 复核。<br>保存记录。</p>',
    '<ol id="schedule" start="3"><li>登记</li><li>复核</li></ol>',
    '<table id="records" data-yb-preset="headerRow">' +
      "<caption>巡检记录表</caption><thead><tr>" +
      '<th scope="col"><strong>环节</strong></th><th scope="col">记录</th>' +
      "</tr></thead><tbody><tr><td>巡检</td><td>核对</td></tr></tbody></table>",
  ]
    .map((block) => "<!-- yibiao:block -->\n" + block)
    .join("\n\n");
  const snapshot = {
    ...fixture,
    chapters: [{ ...chapter, contentHtml: html }],
  };
  const buffer = await buildTechnicalDraftDocx(snapshot);
  expect(await buildTechnicalDraftDocx(snapshot)).toEqual(buffer);
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const document = await zip.file("word/document.xml")!.async("string");

  expect(document).toContain("<w:b/><w:i/>");
  expect(document).toContain("3. ");
  expect(document).toContain("4. ");
  expect(document).toContain("巡检记录表");
  expect(document).toContain("<w:tblHeader/>");
  expect(document.match(/<w:gridCol /g)).toHaveLength(2);
  expect(document.match(/<w:tc>/g)).toHaveLength(4);
  expect(document).not.toContain("<w:b/><w:b/>");
  expect(document).not.toContain("第一行 &lt;核对&gt;");
  expect(document).not.toContain("<table");
});

test("草稿预检拒绝快照内结构无效的 HTML", async () => {
  const chapter = fixture.chapters[0];
  if (chapter.status !== "ready") throw new Error("测试章节尚未采用");
  await expect(
    buildTechnicalDraftDocx({
      ...fixture,
      chapters: [{ ...chapter, contentHtml: '<p id="bad">没有区块标记</p>' }],
    }),
  ).rejects.toThrow("正文格式无效");
});

const assetId = "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f";
const figureBlock = (reference = ` data-yb-asset-ref="${assetId}"`) =>
  "<!-- yibiao:block -->\n" +
  '<figure id="route" data-yb-generation="mermaid" data-yb-size="wide" data-yb-fit="contain">' +
  '<template data-yb-role="prompt">graph TD; A--&gt;B;</template>' +
  `<img alt="巡检路线 &amp; 复核"${reference}>` +
  "<figcaption>图 1 巡检路线</figcaption></figure>";

function figureSnapshot(html: string): TechnicalDraftSnapshot {
  const chapter = fixture.chapters[0];
  if (chapter.status !== "ready") throw new Error("测试章节尚未采用");
  return { ...fixture, chapters: [{ ...chapter, contentHtml: html }] };
}

/** 只造出识别所需的头部字节，Word 端不参与本测试的解码。 */
function png(width: number, height: number) {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

function webp(width: number, height: number) {
  const bytes = Buffer.alloc(30);
  bytes.write("RIFF", 0, "ascii");
  bytes.write("WEBP", 8, "ascii");
  bytes.write("VP8X", 12, "ascii");
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return bytes;
}

test("正文配图能解析到图片时嵌入为行内图片，并写入媒体部件、关系和内容类型", async () => {
  const snapshot = figureSnapshot(figureBlock());
  const image = png(2000, 1000);
  const readImage = (id: string) => (id === assetId ? image : null);
  const buffer = await buildTechnicalDraftDocx(snapshot, readImage);
  expect(await buildTechnicalDraftDocx(snapshot, readImage)).toEqual(buffer);
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  expect(Object.keys(zip.files).sort()).toEqual([
    "[Content_Types].xml",
    "_rels/.rels",
    "word/_rels/document.xml.rels",
    "word/document.xml",
    `word/media/${assetId}.png`,
    "word/styles.xml",
  ]);
  expect(
    await zip.file(`word/media/${assetId}.png`)!.async("nodebuffer"),
  ).toEqual(image);

  const document = await zip.file("word/document.xml")!.async("string");
  // 2000×1000 像素超出版心宽度，等比缩放到版心宽度。
  expect(document).toContain('<wp:extent cx="5731510" cy="2865755"/>');
  expect(document).toContain(
    '<wp:docPr id="1" name="图片 1" descr="巡检路线 &amp; 复核"/>',
  );
  expect(document).toContain('<a:blip r:embed="rId2"/>');
  expect(document).toContain('<w:pStyle w:val="FigureCaption"/>');
  expect(document).toContain("图 1 巡检路线");
  expect(document).not.toContain("【待填写：图片无法导出】");

  const relations = await zip
    .file("word/_rels/document.xml.rels")!
    .async("string");
  expect(relations).toContain(
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${assetId}.png"/>`,
  );
  const types = await zip.file("[Content_Types].xml")!.async("string");
  expect(types).toContain('<Default Extension="png" ContentType="image/png"/>');
});

test("同一资源被两处引用时共用媒体部件，图形编号逐处唯一", async () => {
  const second = figureBlock().replace('id="route"', 'id="flow"');
  const snapshot = figureSnapshot([figureBlock(), second].join("\n\n"));
  const zip = await JSZip.loadAsync(
    await buildTechnicalDraftDocx(snapshot, () => png(100, 50)),
  );
  expect(
    Object.keys(zip.files).filter((name) => name.startsWith("word/media/")),
  ).toEqual([`word/media/${assetId}.png`]);
  const document = await zip.file("word/document.xml")!.async("string");
  expect(document.match(/r:embed="rId2"/g)).toHaveLength(2);
  expect(document).toContain('<wp:docPr id="1"');
  expect(document).toContain('<wp:docPr id="2"');
  // 不放大到超过原始像素尺寸。
  expect(document).toContain('<wp:extent cx="952500" cy="476250"/>');
});

test.each([
  ["尚未绑定资源", figureBlock(""), () => png(100, 50)],
  ["读不到图片", figureBlock(), () => null],
  ["格式不能嵌入", figureBlock(), () => webp(100, 50)],
  ["识别不出格式", figureBlock(), () => Buffer.from("不是图片的文本")],
])("配图%s时写占位段落并保留图注", async (_, html, readImage) => {
  const zip = await JSZip.loadAsync(
    await buildTechnicalDraftDocx(figureSnapshot(html), readImage),
  );
  expect(Object.keys(zip.files)).not.toContain(`word/media/${assetId}.png`);
  const document = await zip.file("word/document.xml")!.async("string");
  expect(document).toContain("【待填写：图片无法导出】");
  expect(document).toContain("图 1 巡检路线");
  expect(document).not.toContain("<w:drawing>");
});

test("不传图片读取函数时配图一律写占位段落", async () => {
  const zip = await JSZip.loadAsync(
    await buildTechnicalDraftDocx(figureSnapshot(figureBlock())),
  );
  const document = await zip.file("word/document.xml")!.async("string");
  expect(document).toContain("【待填写：图片无法导出】");
  expect(document).not.toContain("<w:drawing>");
});
