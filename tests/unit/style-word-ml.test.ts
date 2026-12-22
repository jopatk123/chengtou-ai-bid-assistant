import { expect, test } from "vitest";
import { BUILTIN_STYLE_TEMPLATES } from "../../apps/desktop/src/main/modules/library/builtin-style-templates";
import {
  styleFooterXml,
  styleHeaderXml,
  stylePageTwips,
  styleSectionProperties,
  styleStylesXml,
} from "../../apps/desktop/src/main/modules/template/style-word-ml";

const base = structuredClone(BUILTIN_STYLE_TEMPLATES[0].config);
const official = structuredClone(BUILTIN_STYLE_TEMPLATES[1].config);

test("纸张与页边距换算成缇，横向时宽高互换", () => {
  expect(stylePageTwips(base)).toEqual({
    width: 11906,
    height: 16838,
    top: 1440,
    right: 1797,
    bottom: 1440,
    left: 1797,
    textWidth: 8312,
  });
  const landscape = {
    ...base,
    page: {
      ...base.page,
      size: "A3" as const,
      orientation: "landscape" as const,
    },
  };
  expect(stylePageTwips(landscape)).toMatchObject({
    width: 23811,
    height: 16838,
    textWidth: 23811 - 1797 * 2,
  });
});

test("样式表写入正文字体、字号、倍数行距与首行缩进", () => {
  const styles = styleStylesXml(base);
  expect(styles).toContain(
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">',
  );
  expect(styles).toContain(
    '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/>',
  );
  expect(styles).toContain('<w:sz w:val="24"/>');
  expect(styles).toContain(
    '<w:spacing w:before="0" w:after="0" w:line="360" w:lineRule="auto"/>',
  );
  expect(styles).toContain('<w:ind w:firstLineChars="200" w:firstLine="480"/>');
  expect(styles).toContain('<w:jc w:val="both"/>');
});

test("固定行距按磅值换算", () => {
  const styles = styleStylesXml(official);
  expect(styles).toContain('w:line="560" w:lineRule="exact"');
  expect(styles).toContain('<w:sz w:val="32"/>');
  expect(styles).toContain('w:eastAsia="仿宋_GB2312"');
});

test("三级标题带大纲级别并清零首行缩进", () => {
  const styles = styleStylesXml(base);
  for (const [level, size] of [
    [1, 32],
    [2, 28],
    [3, 24],
  ]) {
    expect(styles).toContain(`w:styleId="Heading${level}"`);
    expect(styles).toContain(`<w:outlineLvl w:val="${level - 1}"/>`);
    expect(styles).toContain(`<w:sz w:val="${size}"/>`);
  }
  const heading = styles.slice(styles.indexOf('w:styleId="Heading1"'));
  expect(heading).toContain('<w:ind w:firstLineChars="0" w:firstLine="0"/>');
  expect(heading).toContain("<w:keepNext/><w:keepLines/>");
});

test("字体名里的引号和尖括号被转义", () => {
  const styles = styleStylesXml({
    ...base,
    body: { ...base.body, fontEastAsia: '标"题<&>' },
  });
  expect(styles).toContain('w:eastAsia="标&quot;题&lt;&amp;&gt;"');
});

test("分节属性写入纸张、页边距、页眉页脚引用和页码编号", () => {
  const section = styleSectionProperties(base, {
    header: "rId2",
    footer: "rId3",
  });
  expect(section).toContain(
    '<w:headerReference w:type="default" r:id="rId2"/>',
  );
  expect(section).toContain(
    '<w:footerReference w:type="default" r:id="rId3"/>',
  );
  expect(section).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
  expect(section).toContain(
    '<w:pgMar w:top="1440" w:right="1797" w:bottom="1440" w:left="1797" w:header="720" w:footer="720" w:gutter="0"/>',
  );
  expect(section).toContain('<w:pgNumType w:fmt="decimal" w:start="1"/>');
});

test("分节属性随纸张方向、页码格式和开关变化", () => {
  const section = styleSectionProperties({
    ...base,
    page: {
      ...base.page,
      size: "B5",
      orientation: "landscape",
      marginTopMm: 20,
    },
    pageNumber: {
      enabled: true,
      format: "romanLower",
      startAt: 3,
      frontMatterNumbered: true,
    },
  });
  expect(section).toContain(
    '<w:pgSz w:w="14173" w:h="9978" w:orient="landscape"/>',
  );
  expect(section).toContain('w:header="567"');
  expect(section).toContain('<w:pgNumType w:fmt="lowerRoman" w:start="3"/>');
  expect(section).not.toContain("headerReference");
  expect(
    styleSectionProperties({
      ...base,
      pageNumber: { ...base.pageNumber, enabled: false },
    }),
  ).not.toContain("pgNumType");
});

test("页眉页脚留空时不生成部件，页码用 PAGE 域", () => {
  expect(styleHeaderXml({ text: null, align: "center" })).toBeNull();
  expect(styleHeaderXml({ text: "公司名称 & 项目", align: "right" })).toContain(
    '<w:jc w:val="right"/></w:pPr><w:r><w:t xml:space="preserve">公司名称 &amp; 项目</w:t>',
  );
  const footer = styleFooterXml(
    { text: null, align: "center" },
    base.pageNumber,
  );
  expect(footer).toContain(
    '<w:instrText xml:space="preserve"> PAGE </w:instrText>',
  );
  expect(footer).toContain("<w:t>1</w:t>");
  expect(
    styleFooterXml({ text: "页脚文字", align: "left" }, base.pageNumber),
  ).toContain(
    '<w:r><w:tab/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r>',
  );
  expect(
    styleFooterXml(
      { text: null, align: "center" },
      { ...base.pageNumber, enabled: false },
    ),
  ).toBeNull();
  expect(
    styleFooterXml(
      { text: null, align: "center" },
      { ...base.pageNumber, startAt: 5 },
    ),
  ).toContain("<w:t>5</w:t>");
});

test("上下边距独立决定页眉页脚距离，关闭页码后页脚文字没有多余制表符", () => {
  const config = { ...base, page: { ...base.page, marginBottomMm: 10 } };
  expect(styleSectionProperties(config)).toContain(
    'w:header="720" w:footer="283"',
  );
  expect(
    styleFooterXml(
      { text: "内部", align: "center" },
      { ...base.pageNumber, enabled: false },
    ),
  ).not.toContain("<w:tab/>");
});

test("正文加粗时标题保留自己的字重，表格文字取消首行缩进", () => {
  const styles = styleStylesXml({
    ...official,
    body: { ...official.body, bold: true },
  });
  const heading = styles
    .split('w:styleId="Heading1"')[1]
    .split("</w:style>")[0];
  expect(heading).not.toContain("<w:basedOn");
  expect(heading).not.toContain("<w:b/>");
  expect(
    styles.split('w:styleId="TableText"')[1].split("</w:style>")[0],
  ).toContain('w:firstLineChars="0"');
});
