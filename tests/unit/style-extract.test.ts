import JSZip from "jszip";
import { expect, test } from "vitest";
import {
  extractStyleTemplate,
  type StyleSourceParts,
} from "../../apps/desktop/src/main/infra/openxml/style-extract";
import { BUILTIN_STYLE_TEMPLATES } from "../../apps/desktop/src/main/modules/library/builtin-style-templates";
import { buildStylePreviewDocx } from "../../apps/desktop/src/main/modules/template/style-preview-docx";
import type { StyleTemplateConfig } from "@chengtou/contracts";

const base = structuredClone(BUILTIN_STYLE_TEMPLATES[0].config);
const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** 用样式部件生成的预览包构造输入，验证「写出再读回」的一致性。 */
async function previewParts(
  config: StyleTemplateConfig,
): Promise<StyleSourceParts> {
  const zip = await JSZip.loadAsync(await buildStylePreviewDocx(config));
  const read = async (name: string) =>
    (await zip.file(name)?.async("string")) ?? "";
  const parts: Record<string, string> = {};
  for (const [name, entry] of Object.entries(zip.files)) {
    const match = /^word\/((?:header|footer)\d*\.xml)$/.exec(name);
    if (match) parts[match[1]] = await entry.async("string");
  }
  return {
    document: await read("word/document.xml"),
    styles: await read("word/styles.xml"),
    relationships: await read("word/_rels/document.xml.rels"),
    parts,
  };
}

function source(parts: Partial<StyleSourceParts>): StyleSourceParts {
  return { document: "", styles: "", relationships: "", parts: {}, ...parts };
}

/** 页面、页眉页脚和页码相关的提示；正文与各级标题的提示以样式名开头。 */
function pageNotes(missing: string[]): string[] {
  return missing.filter((item) => !/^(正文|[一二三]级标题)/.test(item));
}

const SECTION = (inner: string) =>
  `<w:document ${NS}><w:body><w:sectPr>${inner}</w:sectPr></w:body></w:document>`;
const A4 = '<w:pgSz w:w="11906" w:h="16838"/>';
const ONE_INCH =
  '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>';

test.each(BUILTIN_STYLE_TEMPLATES)(
  "内置模板「$name」的预览再导入，配置与原模板一致",
  async (template) => {
    const extracted = extractStyleTemplate(
      await previewParts(template.config),
      base,
    );
    expect(extracted.config).toEqual(template.config);
    expect(extracted.missing).toEqual([]);
  },
);

test("页眉页脚文字、横向纸张和罗马页码能读回", async () => {
  const config: StyleTemplateConfig = {
    ...structuredClone(base),
    page: {
      size: "B5",
      orientation: "landscape",
      marginTopMm: 20,
      marginRightMm: 15,
      marginBottomMm: 20,
      marginLeftMm: 15,
    },
    header: { text: "城投集团 · 投标文件", align: "right" },
    footer: { text: "第 X 页", align: "left" },
    pageNumber: {
      enabled: true,
      format: "romanLower",
      startAt: 3,
      frontMatterNumbered: false,
    },
  };
  const extracted = extractStyleTemplate(await previewParts(config), base);
  expect(extracted.config).toEqual(config);
  expect(extracted.missing).toEqual([]);
});

test("文档没有定义正文和标题样式时整项沿用基准，页眉页脚留空、页码关闭", () => {
  const extracted = extractStyleTemplate(source({}), base);
  expect(extracted.config.body).toEqual(base.body);
  expect(extracted.config.headings).toEqual(base.headings);
  expect(extracted.config.page).toEqual(base.page);
  expect(extracted.config.header).toEqual({ text: null, align: "center" });
  expect(extracted.config.footer).toEqual({ text: null, align: "center" });
  expect(extracted.config.pageNumber).toEqual({
    ...base.pageNumber,
    enabled: false,
  });
  expect(extracted.missing).toEqual([
    ...["正文", "一级标题", "二级标题", "三级标题"].map(
      (label) => `${label}（文档未定义该样式）`,
    ),
    "纸张",
    "页边距",
  ]);
});

test("样式存在但没有设置的项目按 Word 默认读入", () => {
  const extracted = extractStyleTemplate(
    source({
      styles:
        `<w:styles ${NS}>` +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
        '<w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="21"/></w:rPr></w:style>' +
        "</w:styles>",
      document: SECTION(A4 + ONE_INCH),
    }),
    base,
  );
  expect(extracted.config.body).toEqual({
    fontEastAsia: "宋体",
    fontLatin: "Times New Roman",
    sizePt: 10.5,
    bold: false,
    align: "left",
    spaceBeforePt: 0,
    spaceAfterPt: 0,
    lineSpacingMode: "multiple",
    lineSpacing: 1,
    firstLineIndentChars: 0,
  });
  expect(extracted.config.headings).toEqual(base.headings);
  expect(extracted.missing).toEqual([
    "一级标题（文档未定义该样式）",
    "二级标题（文档未定义该样式）",
    "三级标题（文档未定义该样式）",
  ]);
});

test("标题沿 basedOn 链取值并回落到文档默认值，按样式名也能找到标题", () => {
  const extracted = extractStyleTemplate(
    source({
      styles:
        `<w:styles ${NS}><w:docDefaults>` +
        '<w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="等线"/><w:sz w:val="21"/></w:rPr></w:rPrDefault>' +
        '<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
        "</w:docDefaults>" +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:ind w:firstLineChars="200"/></w:pPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/>' +
        '<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="2"><w:name w:val="heading 2"/><w:basedOn w:val="1"/><w:rPr><w:sz w:val="32"/></w:rPr></w:style>' +
        "</w:styles>",
      document: SECTION(A4 + ONE_INCH),
    }),
    base,
  );
  const defaults = {
    fontEastAsia: "等线",
    fontLatin: "Calibri",
    spaceBeforePt: 0,
    spaceAfterPt: 8,
    lineSpacingMode: "multiple",
    lineSpacing: 1.15,
  } as const;
  expect(extracted.config.body).toEqual({
    ...defaults,
    sizePt: 10.5,
    bold: false,
    align: "left",
    firstLineIndentChars: 2,
  });
  expect(extracted.config.headings[0]).toEqual({
    ...defaults,
    sizePt: 22,
    bold: true,
    align: "center",
    firstLineIndentChars: 2,
  });
  expect(extracted.config.headings[1]).toEqual({
    ...defaults,
    sizePt: 16,
    bold: true,
    align: "center",
    firstLineIndentChars: 2,
  });
  // 三级标题在文档里没有定义，整项沿用基准。
  expect(extracted.config.headings[2]).toEqual(base.headings[2]);
  expect(extracted.missing).toEqual(["三级标题（文档未定义该样式）"]);
});

test("越界、读不到和不支持的取值沿用基准并记入 missing", () => {
  const extracted = extractStyleTemplate(
    source({
      styles:
        `<w:styles ${NS}>` +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
        '<w:pPr><w:spacing w:before="3000" w:line="100" w:lineRule="auto"/><w:jc w:val="thaiDistribute"/><w:ind w:firstLineChars="2000"/></w:pPr>' +
        '<w:rPr><w:rFonts w:asciiTheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia"/><w:sz w:val="200"/></w:rPr></w:style>' +
        "</w:styles>",
      document: SECTION(A4 + ONE_INCH),
    }),
    base,
  );
  expect(extracted.config.body).toEqual(base.body);
  expect(extracted.missing).toEqual([
    "正文 · 中文字体",
    "正文 · 西文字体",
    "正文 · 字号",
    "正文 · 行距",
    "正文 · 首行缩进",
    "正文 · 对齐",
    "正文 · 段前间距",
    "一级标题（文档未定义该样式）",
    "二级标题（文档未定义该样式）",
    "三级标题（文档未定义该样式）",
  ]);
});

test("最小值行距按固定值导入并提示核对", () => {
  const extracted = extractStyleTemplate(
    source({
      styles:
        `<w:styles ${NS}>` +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
        '<w:pPr><w:spacing w:line="560" w:lineRule="atLeast"/></w:pPr>' +
        '<w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="仿宋"/><w:sz w:val="32"/></w:rPr></w:style>' +
        "</w:styles>",
    }),
    base,
  );
  expect(extracted.config.body).toMatchObject({
    lineSpacingMode: "exact",
    lineSpacing: 28,
    sizePt: 16,
  });
  expect(extracted.missing).toContain(
    "正文 · 行距（原文为最小值，按固定值导入）",
  );
});

test("纸张和边距越界时整套沿用基准，横向由宽高判断", () => {
  const unreadable = extractStyleTemplate(
    source({
      document: SECTION(
        '<w:pgSz w:w="17000" w:h="17000"/><w:pgMar w:top="11340" w:right="1440" w:bottom="1440" w:left="1440"/>',
      ),
    }),
    base,
  );
  expect(unreadable.config.page).toEqual(base.page);
  expect(unreadable.missing).toEqual(
    expect.arrayContaining(["纸张", "页边距"]),
  );

  const landscape = extractStyleTemplate(
    source({
      document: SECTION(
        '<w:pgSz w:w="16838" w:h="11906"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>',
      ),
    }),
    base,
  );
  expect(landscape.config.page).toEqual({
    size: "A4",
    orientation: "landscape",
    marginTopMm: 25.4,
    marginRightMm: 25.4,
    marginBottomMm: 25.4,
    marginLeftMm: 25.4,
  });
});

test("多节文档按正文分节读页码，前置页有页码时标记为已编号", () => {
  const extracted = extractStyleTemplate(
    source({
      document:
        `<w:document ${NS}><w:body>` +
        `<w:p><w:pPr><w:sectPr><w:footerReference w:type="default" r:id="rId1"/>${A4}${ONE_INCH}</w:sectPr></w:pPr></w:p>` +
        `<w:p/>` +
        `<w:sectPr><w:footerReference w:type="default" r:id="rId2"/>${A4}${ONE_INCH}<w:pgNumType w:fmt="upperRoman" w:start="5"/></w:sectPr>` +
        "</w:body></w:document>",
      relationships:
        '<Relationships><Relationship Id="rId1" Target="/word/footer1.xml"/>' +
        '<Relationship Id="rId2" Target="footer2.xml"/></Relationships>',
      parts: {
        "footer1.xml":
          `<w:ftr ${NS}><w:p><w:r><w:t>目录</w:t></w:r>` +
          '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r>' +
          '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>',
        "footer2.xml":
          `<w:ftr ${NS}><w:p><w:pPr><w:jc w:val="right"/></w:pPr>` +
          '<w:fldSimple w:instr="PAGE"><w:r><w:t>5</w:t></w:r></w:fldSimple></w:p></w:ftr>',
      },
    }),
    base,
  );
  expect(extracted.config.footer).toEqual({ text: null, align: "right" });
  expect(extracted.config.pageNumber).toEqual({
    enabled: true,
    format: "romanUpper",
    startAt: 5,
    frontMatterNumbered: true,
  });
  expect(pageNotes(extracted.missing)).toEqual([]);
});

test("页码在页眉时改为页脚页码并提示，页眉未设对齐时沿用基准", () => {
  const extracted = extractStyleTemplate(
    source({
      document: SECTION(
        `<w:headerReference w:type="default" r:id="rId1"/>${A4}${ONE_INCH}`,
      ),
      relationships:
        '<Relationships><Relationship Id="rId1" Target="header1.xml"/></Relationships>',
      parts: {
        "header1.xml": `<w:hdr ${NS}><w:p><w:r><w:t>公司名称</w:t></w:r><w:r><w:instrText> PAGE </w:instrText></w:r></w:p></w:hdr>`,
      },
    }),
    base,
  );
  expect(extracted.config.header).toEqual({
    text: "公司名称",
    align: "center",
  });
  expect(extracted.config.pageNumber).toEqual({
    enabled: true,
    format: "arabic",
    startAt: 1,
    frontMatterNumbered: false,
  });
  expect(pageNotes(extracted.missing)).toEqual([
    "页码位置（原文在页眉，已改为页脚页码）",
    "页眉对齐",
  ]);
});

test("不支持的页码格式按阿拉伯数字导入并提示", () => {
  const extracted = extractStyleTemplate(
    source({
      document: SECTION(
        `<w:footerReference w:type="default" r:id="rId1"/>${A4}${ONE_INCH}<w:pgNumType w:fmt="chineseCounting" w:start="0"/>`,
      ),
      relationships:
        '<Relationships><Relationship Id="rId1" Target="footer1.xml"/></Relationships>',
      parts: {
        "footer1.xml": `<w:ftr ${NS}><w:p><w:fldSimple w:instr="PAGE"><w:r><w:t>一</w:t></w:r></w:fldSimple></w:p></w:ftr>`,
      },
    }),
    base,
  );
  expect(extracted.config.pageNumber).toEqual({
    enabled: true,
    format: "arabic",
    startAt: 1,
    frontMatterNumbered: false,
  });
  expect(pageNotes(extracted.missing)).toEqual(["页码格式", "页脚对齐"]);
});

test("空的页眉部件按留空处理，不提示缺失", () => {
  const extracted = extractStyleTemplate(
    source({
      document: SECTION(
        `<w:headerReference w:type="default" r:id="rId1"/>${A4}${ONE_INCH}`,
      ),
      relationships:
        '<Relationships><Relationship Id="rId1" Target="header1.xml"/></Relationships>',
      parts: { "header1.xml": `<w:hdr ${NS}/>` },
    }),
    base,
  );
  expect(extracted.config.header).toEqual({ text: null, align: "center" });
  expect(pageNotes(extracted.missing)).toEqual([]);
});

test("标题只改部分属性时继承余下的字体、间距和首行缩进", () => {
  const extracted = extractStyleTemplate(
    source({
      styles:
        '<w:styles><w:style w:styleId="Normal"><w:pPr><w:spacing w:after="120" w:line="360"/><w:ind w:firstLineChars="200"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="仿宋"/></w:rPr></w:style>' +
        '<w:style w:styleId="2"><w:name w:val="标题 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="80"/><w:ind w:left="200"/></w:pPr><w:rPr><w:rFonts w:eastAsia="楷体"/></w:rPr></w:style></w:styles>',
    }),
    base,
  );
  expect(extracted.config.headings[1]).toMatchObject({
    fontLatin: "Calibri",
    fontEastAsia: "楷体",
    lineSpacing: 1.5,
    spaceAfterPt: 6,
    spaceBeforePt: 4,
    firstLineIndentChars: 2,
  });
});

test("沿用上节的页眉页码，前置节的空白页脚不掩盖页眉页码", () => {
  const result = extractStyleTemplate(
    source({
      document:
        '<w:document><w:body><w:p><w:pPr><w:sectPr><w:headerReference r:id="h"/><w:footerReference r:id="f"/></w:sectPr></w:pPr></w:p><w:sectPr><w:pgNumType w:start="5"/></w:sectPr></w:body></w:document>',
      relationships:
        '<Relationships><Relationship Id="h" Target="header1.xml"/><Relationship Id="f" Target="footer1.xml"/></Relationships>',
      parts: {
        "header1.xml":
          '<w:hdr><w:p><w:fldSimple w:instr="page"/></w:p></w:hdr>',
        "footer1.xml": "<w:ftr><w:p/></w:ftr>",
      },
    }),
    base,
  );
  expect(result.config.pageNumber).toMatchObject({
    enabled: true,
    startAt: 5,
    frontMatterNumbered: true,
  });
});

test("兼容文本框只取一次，保留公司名并提示简化总页数", () => {
  const box =
    '<w:txbxContent><w:p><w:r><w:t>公司名称 第 </w:t><w:fldChar w:fldCharType="begin"/><w:instrText> PA</w:instrText><w:instrText>GE </w:instrText><w:fldChar w:fldCharType="end"/><w:t> 页 共 </w:t></w:r><w:fldSimple w:instr="NUMPAGES"/><w:r><w:t> 页</w:t></w:r></w:p></w:txbxContent>';
  const result = extractStyleTemplate(
    source({
      document: SECTION('<w:footerReference r:id="rId1"/>'),
      relationships:
        '<Relationships><Relationship Id="rId1" Target="footer1.xml"/></Relationships>',
      parts: {
        "footer1.xml":
          "<w:ftr><w:p><mc:AlternateContent><mc:Choice>" +
          box +
          "</mc:Choice><mc:Fallback>" +
          box +
          "</mc:Fallback></mc:AlternateContent></w:p></w:ftr>",
      },
    }),
    base,
  );
  expect(result.config.footer.text).toBe("公司名称");
  expect(result.config.pageNumber.enabled).toBe(true);
  expect(result.missing.join("")).toContain("不保留总页数");
});
