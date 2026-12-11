import { expect, test } from "vitest";
import { validateSectionHtml } from "../../apps/desktop/src/main/infra/content/section-html";

const marker = "<!-- yibiao:block -->";
const block = (id: string, content: string) =>
  marker + '\n<p id="' + id + '">' + content + "</p>";

test("读取多个段落范围，保留中文、Unicode、行内格式和 CRLF", () => {
  const a = block(
    "s1_first",
    "<strong>服务期<em>十二个月</em></strong><br />管网\u{1F4C4}",
  );
  const b = block(
    "s1-second",
    "H<sub>2</sub>O、m<sup>2</sup>、<u>复核</u> &amp; &lt; &gt; &#20013; &#x6587;",
  );
  const input = ("\n" + a + "\n \n" + b + "\n").replaceAll("\n", "\r\n");
  const result = validateSectionHtml(input);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.blocks.map(({ id }) => id)).toEqual(["s1_first", "s1-second"]);
  expect(
    result.blocks.map(({ start, end }) => input.slice(start, end)),
  ).toEqual([a.split("\n")[1], b.split("\n")[1]]);
});

test.each([
  ["empty", " \t\r\n"],
  ["marker", '<p id="p1">正文</p>'],
  ["marker", marker + '<p id="p1">正文</p>'],
  ["marker", block("p1", "首段") + "\n\n无块标记"],
  ["separator", block("p1", "首段") + "\n" + block("p2", "次段")],
  ["duplicate_id", block("p1", "首段") + "\n\n" + block("p1", "次段")],
  ["block", block("1p", "正文")],
  ["block", block("p".repeat(65), "正文")],
  ["block", marker + '\n<p id="p1" class="wide">正文</p>'],
  ["block", marker + '\n<table id="p1"></table>'],
  ["tag", block("p1", '<strong class="emphasis">加粗</strong>')],
  ["tag", block("p1", "<h2>不是正文段落</h2>")],
  ["tag", block("p1", "<strong/>")],
  ["mismatch", block("p1", "<u><strong>顺序错误</u></strong>")],
  ["mismatch", block("p1", "正文<br></br>")],
  ["unclosed", block("p1", "正文").slice(0, -4)],
  ["entity", block("p1", "未结束 &amp")],
  ["entity", block("p1", "不支持 &#0;")],
  ["entity", block("p1", "超出 Unicode &#x110000;")],
  ["entity", block("p1", "代理码点 &#xD800;")],
  ["character", block("p1", "控制码 \u0001")],
  ["character", block("p1", "孤立代理 \ud800")],
  ["limit", block("p1", "<em>".repeat(64) + "嵌套" + "</em>".repeat(64))],
  ["limit", block("p1", "字".repeat(500_001))],
])("拒绝 %s", (code, input) => {
  expect(validateSectionHtml(input)).toMatchObject({
    ok: false,
    issue: { code },
  });
});

test("标注第一个错误的行列位置，不产出部分成功结果", () => {
  const good = block("p1", "首段");
  const bad = marker + '\n<p id="p2">\n  <em>次段</strong>\n</p>';
  const input = good + "\n\n" + bad;
  const result = validateSectionHtml(input);
  expect(result).toMatchObject({
    ok: false,
    issue: {
      code: "mismatch",
      line: 6,
      column: 9,
      offset: input.indexOf("</strong>"),
    },
  });
  expect(result).not.toHaveProperty("blocks");
});

const list = (html: string) => marker + "\n" + html;

test("混排段落与单层列表，保留区块顺序、范围和显式起始编号", () => {
  const p = block("step-intro", "安全交底");
  const ordered =
    '<ol start="3" id="step-work">\n <li><strong>巡视</strong></li>\n <li>核验<br>并记录</li>\n</ol>';
  const unordered = "<ul id='step-records'><li>记录日期 &amp; 人员</li></ul>";
  const defaultStart = '<ol id="step-finish"><li>复核后归档</li></ol>';
  const input = [p, list(ordered), list(unordered), list(defaultStart)].join(
    "\n\n",
  );
  const result = validateSectionHtml(input);
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.blocks).toMatchObject([
    { kind: "p", id: "step-intro" },
    { kind: "ol", id: "step-work", listStart: 3 },
    { kind: "ul", id: "step-records" },
    { kind: "ol", id: "step-finish" },
  ]);
  expect(result.blocks[3]).not.toHaveProperty("listStart");
  expect(
    result.blocks.map(({ start, end }) => input.slice(start, end)),
  ).toEqual([p.split("\n")[1], ordered, unordered, defaultStart]);
});

test.each([
  [
    "duplicate_id",
    block("same", "段落") + "\n\n" + list('<ul id="same"><li>清单</li></ul>'),
  ],
  ["list_item", list('<ul id="a"></ul>')],
  ["list_item", list('<ul id="a">不是子项<li>清单</li></ul>')],
  ["list_item", list('<ol id="a"><strong>非列表项</strong></ol>')],
  ["list_item", list('<ul id="a"><br><li>清单</li></ul>')],
  ["list_item", list('<ul id="a"><li/></ul>')],
  ["tag", list('<ol id="a"><li class="custom">清单</li></ol>')],
  ["tag", list('<ol id="a"><li><ul><li>不支持嵌套</li></ul></li></ol>')],
  ["tag", list('<ul id="a"><li><li>缺少闭合</li></ul>')],
  ["mismatch", list('<ul id="a"><li>清单</ul>')],
  ["mismatch", list('<ul id="a"><li>清单</li></ol>')],
  ["unclosed", list('<ul id="a"><li>清单</li>')],
  ["block", list('<ol start="2"><li>没有区块号</li></ol>')],
  ["block", list('<ol id="a" id="b"><li>重复区块号属性</li></ol>')],
  ["block", list('<ul id="a" start="2"><li>无序列表不能编号</li></ul>')],
  ["block", list('<ol id="a" start="-1"><li>必须为正整数</li></ol>')],
  ["block", list('<ol id="a" start="2.5"><li>小数编号</li></ol>')],
  ["block", list('<ol id="a" start="2147483648"><li>编号超限</li></ol>')],
  ["block", list('<ol id="a" start="1" start="2"><li>重复编号属性</li></ol>')],
])("拒绝列表问题 %s", (code, input) => {
  expect(validateSectionHtml(input)).toMatchObject({
    ok: false,
    issue: { code },
  });
});

const table = (
  rows: string,
  header = '<th scope="col">环节</th><th scope="col">内容</th>',
) =>
  marker +
  '\n<table data-yb-preset="headerRow" id="work-table">' +
  "<caption>巡检记录 &amp; 复核</caption>\n" +
  "<thead><tr>" +
  header +
  "</tr></thead>\n<tbody>" +
  rows +
  "</tbody></table>";
const dataRow = "<tr><td>巡检</td><td><strong>归档</strong><br>复核</td></tr>";

test("验证带表题和列标题的矩形表格，保留区块范围", () => {
  const content = table(dataRow + "\n" + dataRow);
  const input = block("intro", "按下表执行。") + "\n\n" + content;
  const result = validateSectionHtml(input);
  expect(result).toMatchObject({
    ok: true,
    blocks: [
      { kind: "p", id: "intro" },
      { kind: "table", id: "work-table", table: { columns: 2, rows: 2 } },
    ],
  });
  if (!result.ok) return;
  const { start, end } = result.blocks[1];
  expect(input.slice(start, end)).toBe(content.slice(marker.length + 1));
});

test.each([
  ["缺少表题", table(dataRow).replace(/<caption>.*<\/caption>/, "")],
  ["列标题缺少 scope", table(dataRow, "<th>环节</th><th>内容</th>")],
  ["列标题使用行作用域", table(dataRow).replace('scope="col"', 'scope="row"')],
  ["数据行缺列", table("<tr><td>巡检</td></tr>")],
  ["数据行多列", table(dataRow.replace("</tr>", "<td>多列</td></tr>"))],
  ["空表体", table("")],
  ["缺少闭合标签", table(dataRow).replace("</td>", "")],
  ["嵌套表格", table(dataRow.replace("巡检", "<table></table>"))],
  ["表格内的链接", table(dataRow.replace("巡检", '<a href="x">巡检</a>'))],
  ["合并单元格", table(dataRow.replace("<td>", '<td colspan="2">'))],
  ["列数超过限制", table(dataRow, '<th scope="col">环节</th>'.repeat(13))],
  ["行数超过限制", table(dataRow.repeat(201))],
])("拒绝表格问题 %s", (_, input) => {
  expect(validateSectionHtml(input)).toMatchObject({
    ok: false,
    issue: { code: "table" },
  });
});

const assetId = "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f";
const figureAttributes =
  'id="route" data-yb-generation="mermaid" data-yb-size="wide" data-yb-fit="contain"';
const figureContent =
  '<template data-yb-role="prompt">graph TD; A--&gt;B;</template>' +
  `<img alt="巡检路线" data-yb-asset-ref="${assetId}">` +
  "<figcaption>图 1 巡检路线</figcaption>";
const figure = (attributes = figureAttributes, content = figureContent) =>
  marker + "\n<figure " + attributes + ">" + content + "</figure>";

test("验证独立配图并保留区块范围，资源编号可由程序后补", () => {
  const content = figure();
  const input = block("intro", "路线见下图。") + "\n\n" + content;
  const result = validateSectionHtml(input);
  expect(result).toMatchObject({
    ok: true,
    blocks: [
      { kind: "p", id: "intro" },
      {
        kind: "figure",
        id: "route",
        figure: {
          generation: "mermaid",
          size: "wide",
          fit: "contain",
          assetRef: assetId,
        },
      },
    ],
  });
  if (!result.ok) return;
  const { start, end } = result.blocks[1];
  expect(input.slice(start, end)).toBe(content.slice(marker.length + 1));

  const unbound = figure(
    figureAttributes,
    figureContent.replace(` data-yb-asset-ref="${assetId}"`, ""),
  );
  expect(validateSectionHtml(unbound)).toMatchObject({
    ok: true,
    blocks: [{ kind: "figure", figure: { assetRef: null } }],
  });
});

test("配图解析给出提示词原文和图片属性区的位置，程序可在该处写入资源编号", () => {
  const unbound = figure(
    figureAttributes,
    figureContent.replace(` data-yb-asset-ref="${assetId}"`, ""),
  );
  const result = validateSectionHtml(unbound);
  expect(result).toMatchObject({
    ok: true,
    blocks: [{ figure: { prompt: "graph TD; A-->B;", assetRef: null } }],
  });
  if (!result.ok) return;
  const { imageStart } = result.blocks[0].figure!;
  expect(unbound.slice(imageStart, imageStart + 5)).toBe(" alt=");
  const bound =
    unbound.slice(0, imageStart) +
    ` data-yb-asset-ref="${assetId}"` +
    unbound.slice(imageStart);
  expect(validateSectionHtml(bound)).toMatchObject({
    ok: true,
    blocks: [{ figure: { assetRef: assetId } }],
  });
});

test("配图允许属性乱序、子元素间换行、自闭合图片和空图注", () => {
  const content = figure(
    'data-yb-fit="cover" data-yb-size="square" id="route" data-yb-generation="ai_image"',
    '\n  <template data-yb-role="prompt">厂区鸟瞰 &lt;示意&gt;</template>\n' +
      '  <img alt="厂区 &quot;鸟瞰&quot; &apos;A&apos;" />\n' +
      "  <figcaption></figcaption>\n",
  );
  expect(validateSectionHtml(content)).toMatchObject({
    ok: true,
    blocks: [
      {
        kind: "figure",
        figure: {
          generation: "ai_image",
          size: "square",
          fit: "cover",
          assetRef: null,
        },
      },
    ],
  });
});

test.each([
  ["缺少区块号", "block", figure(figureAttributes.replace('id="route" ', ""))],
  [
    "缺少生成方式",
    "block",
    figure(figureAttributes.replace(' data-yb-generation="mermaid"', "")),
  ],
  [
    "缺少尺寸",
    "block",
    figure(figureAttributes.replace(' data-yb-size="wide"', "")),
  ],
  [
    "缺少适应方式",
    "block",
    figure(figureAttributes.replace(' data-yb-fit="contain"', "")),
  ],
  [
    "资信库图片不进技术正文",
    "block",
    figure(figureAttributes.replace("mermaid", "library")),
  ],
  [
    "商务附件不进技术正文",
    "block",
    figure(figureAttributes.replace("mermaid", "attachment")),
  ],
  ["未知的尺寸", "block", figure(figureAttributes.replace("wide", "huge"))],
  ["重复属性", "block", figure(figureAttributes + ' data-yb-size="tall"')],
  ["多余属性", "block", figure(figureAttributes + ' class="wide"')],
  ["区块号重复", "duplicate_id", block("route", "首段") + "\n\n" + figure()],
  [
    "缺少提示词",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace(/<template.*<\/template>/, ""),
    ),
  ],
  [
    "提示词为空",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace(/>[^<]*<\/template>/, "> \n </template>"),
    ),
  ],
  [
    "提示词含标签",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace("graph TD", "<strong>graph TD</strong>"),
    ),
  ],
  [
    "提示词角色不对",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace('data-yb-role="prompt"', 'data-yb-role="caption"'),
    ),
  ],
  [
    "提示词尖括号未转义",
    "figure",
    figure(figureAttributes, figureContent.replace("A--&gt;B", "A--<b>B")),
  ],
  [
    "图片带本地路径",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace("<img ", '<img src="assets/route.png" '),
    ),
  ],
  [
    "图片带绝对路径",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace("<img ", '<img src="/etc/passwd" '),
    ),
  ],
  [
    "图片带远程链接",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace("<img ", '<img src="https://example.test/a.png" '),
    ),
  ],
  [
    "图片带 base64",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace("<img ", '<img src="data:image/png;base64,AAAA" '),
    ),
  ],
  [
    "图片缺少说明",
    "figure",
    figure(figureAttributes, figureContent.replace(' alt="巡检路线"', "")),
  ],
  [
    "图片说明为空",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace('alt="巡检路线"', 'alt="  "'),
    ),
  ],
  [
    "图片说明含尖括号",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace('alt="巡检路线"', 'alt="A<B"'),
    ),
  ],
  [
    "重复图片说明",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace('alt="巡检路线"', 'alt="巡检路线" alt="路线"'),
    ),
  ],
  [
    "资源编号无效",
    "figure",
    figure(figureAttributes, figureContent.replace(assetId, "not-an-id")),
  ],
  [
    "资源编号重复",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace(
        `data-yb-asset-ref="${assetId}"`,
        `data-yb-asset-ref="${assetId}" data-yb-asset-ref="${assetId}"`,
      ),
    ),
  ],
  [
    "图片写了结束标签",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace(
        `data-yb-asset-ref="${assetId}">`,
        `data-yb-asset-ref="${assetId}"></img>`,
      ),
    ),
  ],
  [
    "缺少图注",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace(/<figcaption>.*<\/figcaption>/, ""),
    ),
  ],
  [
    "图注未闭合",
    "figure",
    figure(figureAttributes, figureContent.replace("</figcaption>", "")),
  ],
  [
    "图注含不支持的标签",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace("<figcaption>", '<figcaption><a href="x">'),
    ),
  ],
  [
    "提示词与图片顺序颠倒",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace(/<template.*<\/template>/, "") +
        figureContent.match(/<template.*<\/template>/)![0],
    ),
  ],
  [
    "两张图片",
    "figure",
    figure(
      figureAttributes,
      figureContent.replace("<figcaption>", '<img alt="第二张"><figcaption>'),
    ),
  ],
  ["缺少结束标签", "figure", figure().slice(0, -"</figure>".length)],
])("拒绝配图问题 %s", (_, code, input) => {
  expect(validateSectionHtml(input)).toMatchObject({
    ok: false,
    issue: { code },
  });
});
