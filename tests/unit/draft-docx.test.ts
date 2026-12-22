import type { TechnicalDraftSnapshot } from "@chengtou/contracts";
import { expect, test } from "vitest";
import JSZip from "jszip";
import mammoth from "mammoth";
import { buildTechnicalDraftDocx } from "../../apps/desktop/src/main/modules/export/draft-docx";
import { buildStylePreviewDocx } from "../../apps/desktop/src/main/modules/template/style-preview-docx";
import { BUILTIN_STYLE_TEMPLATES } from "../../apps/desktop/src/main/modules/library/builtin-style-templates";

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

const official = BUILTIN_STYLE_TEMPLATES[1];
const styled = (config = official.config): TechnicalDraftSnapshot => ({
  ...fixture,
  style: {
    templateId: official.id,
    name: official.name,
    version: 1,
    config: structuredClone(config),
  },
});

test("套用样式模板后按模板排版：纸张、边距、字体、页脚页码，草稿辅助样式随之缩放", async () => {
  const snapshot = styled();
  const buffer = await buildTechnicalDraftDocx(snapshot);
  expect(await buildTechnicalDraftDocx(snapshot)).toEqual(buffer);
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  expect(Object.keys(zip.files).sort()).toEqual([
    "[Content_Types].xml",
    "_rels/.rels",
    "word/_rels/document.xml.rels",
    "word/document.xml",
    "word/footer1.xml",
    "word/styles.xml",
  ]);
  const document = await zip.file("word/document.xml")!.async("string");
  expect(document).toContain(
    '<w:footerReference w:type="default" r:id="rId2"/>',
  );
  expect(document).toContain(
    '<w:pgMar w:top="2098" w:right="1474" w:bottom="1984" w:left="1587"',
  );
  const styles = await zip.file("word/styles.xml")!.async("string");
  expect(styles).toContain('w:eastAsia="仿宋_GB2312"');
  expect(styles).toContain('w:line="560" w:lineRule="exact"');
  expect(styles).toContain('w:styleId="DraftTitle"');
  // 正文三号（16 磅）：草稿标题放大 6 磅，说明缩小 2 磅，图注缩小 1.5 磅。
  expect(styles).toContain('<w:sz w:val="44"/>');
  expect(styles).toContain('<w:sz w:val="28"/>');
  expect(styles).toContain('<w:sz w:val="29"/>');
  const footer = await zip.file("word/footer1.xml")!.async("string");
  expect(footer).toContain("PAGE");
  // 用真实的 DOCX 读取器解析一遍，确认每个部件都是合法的 XML。
  expect((await mammoth.extractRawText({ buffer })).value).toContain(
    "技术标草稿",
  );
});

test("套用样式后表格按内容分配列宽，序号列不会和内容列等宽", async () => {
  const chapter = fixture.chapters[0];
  if (chapter.status !== "ready") throw new Error("测试章节尚未采用");
  const html = [
    "<!-- yibiao:block -->\n" +
      '<table id="rows" data-yb-preset="headerRow">' +
      "<caption>巡检台账</caption><thead><tr>" +
      '<th scope="col">序号</th><th scope="col">内容</th>' +
      "</tr></thead><tbody><tr><td>1</td>" +
      "<td>每日巡检一次并汇总巡检记录，异常情况当日上报。</td></tr></tbody></table>",
  ].join("");
  const grid = async (styleLayout?: TechnicalDraftSnapshot["styleLayout"]) => {
    const zip = await JSZip.loadAsync(
      await buildTechnicalDraftDocx({
        ...styled(),
        styleLayout,
        chapters: [{ ...chapter, contentHtml: html }],
      }),
    );
    const document = await zip.file("word/document.xml")!.async("string");
    return [...document.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((match) =>
      Number(match[1]),
    );
  };
  // 同一份长短列样本，分别覆盖历史等分、末列补余和按内容分配。
  expect(await grid()).toEqual([4422, 4422]);
  expect(await grid("template-v2")).toEqual([4422, 4423]);
  const widths = await grid("template-v3");
  expect(widths).toHaveLength(2);
  expect(widths[0]).toBeLessThan(widths[1]);
  // 列宽总和仍等于版心，表格不会缩出版心或留缝。
  expect(widths[0] + widths[1]).toBe(8845);
});

test("样式预览和套用样式的草稿都能被 DOCX 读取器解析", async () => {
  for (const buffer of [
    await buildStylePreviewDocx(official.config),
    await buildTechnicalDraftDocx(styled()),
    await buildTechnicalDraftDocx({ ...fixture, style: undefined }),
  ]) {
    expect((await mammoth.extractRawText({ buffer })).value).not.toBe("");
  }
});

test("套用样式后表格和配图按模板版心缩放，页眉页脚关系编号接在图片之后", async () => {
  const chapter = fixture.chapters[0];
  if (chapter.status !== "ready") throw new Error("测试章节尚未采用");
  const html = [
    "<!-- yibiao:block -->\n" +
      '<table id="records" data-yb-preset="headerRow">' +
      "<caption>巡检记录表</caption><thead><tr>" +
      '<th scope="col">环节</th><th scope="col">记录</th>' +
      "</tr></thead><tbody><tr><td>巡检</td><td>核对</td></tr></tbody></table>",
    figureBlock(),
  ].join("\n\n");
  const snapshot: TechnicalDraftSnapshot = {
    ...styled({
      ...official.config,
      header: { text: "项目页眉", align: "center" },
    }),
    chapters: [{ ...chapter, contentHtml: html }],
  };
  const zip = await JSZip.loadAsync(
    await buildTechnicalDraftDocx(snapshot, () => png(2000, 1000)),
    { checkCRC32: true },
  );
  const document = await zip.file("word/document.xml")!.async("string");
  // 版心宽 11906 − 1587 − 1474 = 8845 缇，两列等分。
  expect(document).toContain('<w:tblW w:w="8844" w:type="dxa"/>');
  expect(document).toContain('<w:gridCol w:w="4422"/>');
  expect(document).toContain('<wp:extent cx="5616575" cy="2808288"/>');
  expect(document).toContain('<a:blip r:embed="rId2"/>');
  expect(document).toContain(
    '<w:headerReference w:type="default" r:id="rId3"/>',
  );
  expect(document).toContain(
    '<w:footerReference w:type="default" r:id="rId4"/>',
  );
  const relations = await zip
    .file("word/_rels/document.xml.rels")!
    .async("string");
  expect(relations).toContain(
    'Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"',
  );
  expect(relations).toContain(
    'Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"',
  );
  expect(await zip.file("word/header1.xml")!.async("string")).toContain(
    "项目页眉",
  );
});

test("没有样式的历史快照仍按内置版式渲染", async () => {
  const zip = await JSZip.loadAsync(
    await buildTechnicalDraftDocx({ ...fixture, style: undefined }),
  );
  const document = await zip.file("word/document.xml")!.async("string");
  expect(document).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
  expect(document).toContain(
    '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"',
  );
  expect(document).not.toContain("footerReference");
  expect(Object.keys(zip.files)).not.toContain("word/footer1.xml");
});

const withToc = (snapshot: TechnicalDraftSnapshot): TechnicalDraftSnapshot => ({
  ...snapshot,
  toc: "front-matter-v1",
});

test("写目录页的草稿：前置页另起一节，写入目录域、章节书签和正文起始页的页码引用", async () => {
  const snapshot = withToc(styled());
  const buffer = await buildTechnicalDraftDocx(snapshot);
  expect(await buildTechnicalDraftDocx(snapshot)).toEqual(buffer);
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const document = await zip.file("word/document.xml")!.async("string");

  // 目录标题不带大纲级别，目录域和页码引用域的开始标记都带更新标记。
  expect(document).toContain('<w:pStyle w:val="TocTitle"/>');
  expect(document).toContain(
    '<w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText>',
  );
  expect(document).toContain(
    '<w:instrText xml:space="preserve"> PAGEREF ch_1_chapter_1 </w:instrText>',
  );
  expect(
    document.match(/<w:fldChar w:fldCharType="begin" w:dirty="true"\/>/g),
  ).toHaveLength(2);
  // 每个章节标题一个书签，起止标记按编号配对。
  expect(document).toContain(
    '<w:bookmarkStart w:id="1" w:name="ch_1_chapter_1"/><w:r><w:t xml:space="preserve">1. 拟响应章节</w:t></w:r><w:bookmarkEnd w:id="1"/>',
  );
  expect(document).toContain(
    '<w:bookmarkStart w:id="2" w:name="ch_2_chapter_2"/><w:r><w:t xml:space="preserve">2. 尚未修改</w:t></w:r><w:bookmarkEnd w:id="2"/>',
  );
  // 前置节收在分节段落里，不带页脚也不编号；正文节带页脚并从起始页码起编。
  const front = document.slice(
    document.indexOf("<w:sectPr>"),
    document.indexOf("</w:sectPr>"),
  );
  expect(front).toContain('<w:type w:val="nextPage"/>');
  expect(front).not.toContain("footerReference");
  expect(front).not.toContain("pgNumType");
  const body = document.slice(document.lastIndexOf("<w:sectPr>"));
  expect(body).toContain('<w:footerReference w:type="default" r:id="rId2"/>');
  expect(body).toContain('<w:pgNumType w:fmt="decimal" w:start="1"/>');
  expect(body).not.toContain('<w:type w:val="nextPage"/>');
  expect(document).toContain("目录与页码是域，需在 WPS 更新域后核对");
  expect(document).not.toContain("本文未生成目录页码");

  const styles = await zip.file("word/styles.xml")!.async("string");
  const tocTitle = styles.slice(styles.indexOf('w:styleId="TocTitle"'));
  expect(tocTitle.slice(0, tocTitle.indexOf("</w:style>"))).not.toContain(
    "outlineLvl",
  );
  expect((await mammoth.extractRawText({ buffer })).value).toContain(
    "技术标草稿",
  );
});

test("前置页编号时与正文共用页脚并从 1 起编；不编号时前置页只留页脚文字", async () => {
  const footer = { text: "城投技术标", align: "center" as const };
  const numbered = withToc(
    styled({
      ...official.config,
      footer,
      pageNumber: { ...official.config.pageNumber, frontMatterNumbered: true },
    }),
  );
  const numberedZip = await JSZip.loadAsync(
    await buildTechnicalDraftDocx(numbered),
  );
  expect(Object.keys(numberedZip.files)).not.toContain("word/footer2.xml");
  const numberedDocument = await numberedZip
    .file("word/document.xml")!
    .async("string");
  const numberedFront = numberedDocument.slice(
    0,
    numberedDocument.indexOf("</w:sectPr>"),
  );
  expect(numberedFront).toContain(
    '<w:footerReference w:type="default" r:id="rId2"/>',
  );
  expect(numberedFront).toContain('<w:pgNumType w:fmt="decimal" w:start="1"/>');

  const unnumbered = withToc(styled({ ...official.config, footer }));
  const zip = await JSZip.loadAsync(await buildTechnicalDraftDocx(unnumbered));
  const document = await zip.file("word/document.xml")!.async("string");
  const front = document.slice(0, document.indexOf("</w:sectPr>"));
  // 前置页脚是单独的部件：只有页脚文字，没有页码域。
  expect(front).toContain('<w:footerReference w:type="default" r:id="rId3"/>');
  expect(front).not.toContain("pgNumType");
  const frontFooter = await zip.file("word/footer2.xml")!.async("string");
  expect(frontFooter).toContain("城投技术标");
  expect(frontFooter).not.toContain("PAGE");
  expect(await zip.file("word/footer1.xml")!.async("string")).toContain("PAGE");
  const relations = await zip
    .file("word/_rels/document.xml.rels")!
    .async("string");
  expect(relations).toContain('Id="rId3"');
  expect(relations).toContain('Target="footer2.xml"');
  expect(await zip.file("[Content_Types].xml")!.async("string")).toContain(
    '<Override PartName="/word/footer2.xml"',
  );
});

test("没有样式的快照写目录页时沿用内置版式，并补上目录标题样式", async () => {
  const zip = await JSZip.loadAsync(
    await buildTechnicalDraftDocx(withToc({ ...fixture, style: undefined })),
  );
  const document = await zip.file("word/document.xml")!.async("string");
  expect(document).toContain(
    '<w:p><w:pPr><w:sectPr><w:type w:val="nextPage"/><w:pgSz w:w="11906" w:h="16838"/>',
  );
  expect(document).toContain(
    '<w:bookmarkStart w:id="1" w:name="ch_1_chapter_1"/>',
  );
  expect(await zip.file("word/styles.xml")!.async("string")).toContain(
    'w:styleId="TocTitle"',
  );
});

test("没有章节时只写目录域，不写正文起始页的页码引用", async () => {
  const zip = await JSZip.loadAsync(
    await buildTechnicalDraftDocx(withToc({ ...fixture, chapters: [] })),
  );
  const document = await zip.file("word/document.xml")!.async("string");
  expect(document).toContain(" TOC ");
  expect(document).not.toContain("PAGEREF");
  expect(document).not.toContain("bookmarkStart");
});

test("新模板快照不会用固定行距裁图，表格与预览一样铺满版心，历史快照仍按旧版生成", async () => {
  const table =
    '<!-- yibiao:block -->\n<table id="records" data-yb-preset="headerRow"><caption>服务</caption><thead><tr><th scope="col">环节</th><th scope="col">记录</th></tr></thead><tbody><tr><td>巡检</td><td>核对</td></tr></tbody></table>';
  const old = {
    ...styled(),
    ...figureSnapshot(table + "\n\n" + figureBlock()),
  };
  const xml = async (snapshot: TechnicalDraftSnapshot) => {
    const zip = await JSZip.loadAsync(
      await buildTechnicalDraftDocx(snapshot, () => png(1200, 900)),
    );
    return zip.file("word/document.xml")!.async("string");
  };
  const current = await xml({ ...old, styleLayout: "template-v2" });
  expect(current).toContain(
    '<w:keepNext/><w:spacing w:line="240" w:lineRule="auto"/><w:ind w:firstLineChars="0" w:firstLine="0"/><w:jc w:val="center"/>',
  );
  expect(current).toContain('<w:tblW w:w="8845"');
  expect(current).toContain('<w:gridCol w:w="4422"/><w:gridCol w:w="4423"/>');
  expect(current.match(/w:pStyle w:val="TableText"/g)).toHaveLength(4);
  const legacy = await xml(old);
  expect(legacy).not.toContain("TableText");
  expect(legacy).toContain('<w:tblW w:w="8844"');
});

test("新草稿封面按章统计正文占位并去除原章号，历史快照保持原样", async () => {
  const first = fixture.chapters[0];
  if (first.status !== "ready") throw new Error("缺少正文");
  const sample = {
    ...fixture,
    chapters: [
      {
        ...first,
        title: "一、技术响应表",
        paragraphs: ["【待填写】和【待复核：人员】"],
      },
      fixture.chapters[1],
    ],
  };
  async function xml(snapshot: TechnicalDraftSnapshot) {
    const zip = await JSZip.loadAsync(await buildTechnicalDraftDocx(snapshot));
    return zip.file("word/document.xml")!.async("string");
  }
  const current = await xml({ ...sample, headingLayout: "single-number-v2" });
  expect(current).toContain("1. 技术响应表");
  expect(current).toContain("待补齐或复核章节：2");
  const old = await xml(sample);
  expect(old).toContain("1. 一、技术响应表");
  expect(old).toContain("待补齐或复核章节：1");
  const unverified = {
    ...sample,
    headingLayout: "single-number-v2" as const,
    chapters: [{ ...first, paragraphs: ["【待核实】"] }],
  };
  expect(await xml(unverified)).toContain("待补齐或复核章节：0");
  expect(await xml({ ...unverified, countUnverified: true })).toContain(
    "待补齐或复核章节：1",
  );
});

test("正文分节起始页缓存使用模板编号并保留动态页码引用", async () => {
  const style = BUILTIN_STYLE_TEMPLATES[0];
  const buffer = await buildTechnicalDraftDocx({
    ...fixture,
    headingLayout: "single-number-v2",
    toc: "front-matter-v1",
    styleLayout: "template-v3",
    style: {
      name: style.name,
      templateId: style.id,
      version: 1,
      config: {
        ...style.config,
        pageNumber: { ...style.config.pageNumber, startAt: 7 },
      },
    },
  });
  const xml = await (
    await JSZip.loadAsync(buffer)
  )
    .file("word/document.xml")!
    .async("string");
  expect(xml).toContain("PAGEREF");
  expect(xml).toMatch(/PAGEREF[^]*?<w:t[^>]*>7<\/w:t>/u);
  expect(xml).not.toContain("待按 F9 更新");
});
