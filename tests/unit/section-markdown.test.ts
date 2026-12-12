import { expect, test } from "vitest";
import { validateSectionHtml } from "../../apps/desktop/src/main/infra/content/section-html";
import {
  readMarkdownFigureBlocks,
  writeMarkdownFigureAssets,
} from "../../apps/desktop/src/main/infra/content/section-markdown-figure";
import {
  convertSectionMarkdown,
  figurePlaceholderText,
  isFigurePlaceholder,
} from "../../apps/desktop/src/main/infra/content/section-markdown";

test("转换文本、硬换行、简单强调和扁平列表，结果通过独立校验", () => {
  const markdown = [
    "本工点 **安全交底** 与 *复核*。  ",
    "A & B，数量 < 7。",
    "软换行合并，task_id 保留。",
    "",
    "3. 先登记",
    "4. 再复核",
    "",
    "- 台账",
    "- 报告",
  ].join("\r\n");
  const result = convertSectionMarkdown(markdown, "s17");
  expect(result).toEqual({
    ok: true,
    html: [
      '<!-- yibiao:block -->\n<p id="s17-b1">本工点 <strong>安全交底</strong> 与 <em>复核</em>。<br>A &amp; B，数量 &lt; 7。 软换行合并，task_id 保留。</p>',
      '<!-- yibiao:block -->\n<ol id="s17-b2" start="3"><li>先登记</li><li>再复核</li></ol>',
      '<!-- yibiao:block -->\n<ul id="s17-b3"><li>台账</li><li>报告</li></ul>',
    ].join("\n\n"),
  });
  if (!result.ok) return;
  expect(validateSectionHtml(result.html)).toMatchObject({
    ok: true,
    blocks: [
      { kind: "p", id: "s17-b1" },
      { kind: "ol", id: "s17-b2", listStart: 3 },
      { kind: "ul", id: "s17-b3" },
    ],
  });
  expect(convertSectionMarkdown(markdown, "s17")).toEqual(result);
  expect(convertSectionMarkdown("同文", "s18")).toMatchObject({
    ok: true,
    html: expect.stringContaining('id="s18-b1"'),
  });
});

test.each([
  ["empty", 1, " \n\t"],
  ["limit", 1, "字".repeat(100_001)],
  ["invalid_html", 1, "&".repeat(100_000)],
  ["syntax", 3, "已读取\n\n# 标题另在目录"],
  ["syntax", 2, "正文\n---"],
  ["syntax", 1, "> 不是正文"],
  ["syntax", 1, "<p>这是原始标记</p>"],
  ["syntax", 1, "<notice@example.test>"],
  ["syntax", 1, "不静默改写预编码的 &amp;"],
  ["syntax", 1, "\x60\x60\x60md"],
  ["syntax", 1, "| 工序 | 负责人 |"],
  ["syntax", 1, "附图 ![描述](asset.png)"],
  ["syntax", 1, "[外部链接](https://example.test)"],
  ["syntax", 2, "正文\n![图](a.png)"],
  ["syntax", 2, "![图](a.png)\n正文"],
  ["syntax", 1, "![图 *说明*](a.png)"],
  ["syntax", 1, '![图](a.png "标题")'],
  ["syntax", 1, "![图](<a.png>)"],
  ["syntax", 1, "![图]()"],
  ["syntax", 1, "![图](a.png) 尾部说明"],
  ["syntax", 1, "操作 **未闭合"],
  ["syntax", 1, "***不支持嵌套***"],
  ["syntax", 1, "这是 _不支持的强调_"],
  ["syntax", 2, "- 列表项\n  - 嵌套项目"],
  ["syntax", 2, "- 第一项\n- - 嵌套项目"],
  ["syntax", 1, "3. # 项内标题"],
  ["syntax", 1, "- > 项内引用"],
  ["syntax", 1, "1. 2. 项内编号"],
  ["syntax", 1, "-     项内代码"],
  ["syntax", 2, "- 列表项\n新段落前没有空行"],
  ["syntax", 2, "- 第一项\n+ 混用了标记"],
  ["syntax", 2, "安全正文\n控制码 \u0000"],
  ["numbering", 2, "5. 巡视\n7. 核对"],
  ["numbering", 1, "0. 无效"],
  ["numbering", 1, "2147483648. 无效"],
  ["numbering", 1, "1) 不支持的格式"],
  ["numbering", 1, "1. "],
])("拒绝 %s，不返回部分正文", (code, line, input) => {
  const result = convertSectionMarkdown(input, "test");
  expect(result).toMatchObject({ ok: false, issue: { code, line } });
  expect(result).not.toHaveProperty("html");
});

test("章节前缀必须可用于稳定、安全的块 ID", () => {
  for (const id of ["", "第一节", "1_section", 's"2', "a".repeat(49)]) {
    expect(convertSectionMarkdown("正文", id)).toMatchObject({
      ok: false,
      issue: { code: "scope", line: 1 },
    });
  }
  expect(convertSectionMarkdown("正文", "a".repeat(48)).ok).toBe(true);
});

test("独占一行的图片引用降级为占位段落，转换后仍通过独立校验", () => {
  const input = [
    "正文段落。",
    "",
    "![巡检路线图](assets/route.png)",
    "",
    "![](assets/blank.png)",
    "",
    "- 归档",
  ].join("\n");
  const result = convertSectionMarkdown(input, "fig");
  expect(result).toEqual({
    ok: true,
    html: [
      '<!-- yibiao:block -->\n<p id="fig-b1">正文段落。</p>',
      '<!-- yibiao:block -->\n<p id="fig-b2">【配图占位：巡检路线图】</p>',
      '<!-- yibiao:block -->\n<p id="fig-b3">【配图占位】</p>',
      '<!-- yibiao:block -->\n<ul id="fig-b4"><li>归档</li></ul>',
    ].join("\n\n"),
  });
  if (!result.ok) return;
  expect(validateSectionHtml(result.html)).toMatchObject({
    ok: true,
    blocks: [{ kind: "p" }, { kind: "p" }, { kind: "p" }, { kind: "ul" }],
  });
  expect(convertSectionMarkdown(input, "fig")).toEqual(result);
});

const tableLines = [
  "表：巡检 & 复核记录",
  "| **环节** | 记录 |",
  "| --- | --- |",
  "| 巡检 | 结果 < 3 |",
  "| 复核 | |",
];

test("将带表题的管道表格转换为经过校验的技术标区块", () => {
  const input = ["如下安排。", "", ...tableLines, "", "- 归档"].join("\r\n");
  const result = convertSectionMarkdown(input, "model-section");
  expect(result).toMatchObject({
    ok: true,
    html: expect.stringContaining(
      '<table id="model-section-b2" data-yb-preset="headerRow">' +
        "<caption>巡检 &amp; 复核记录</caption>" +
        '<thead><tr><th scope="col"><strong>环节</strong></th><th scope="col">记录</th></tr></thead>' +
        "<tbody><tr><td>巡检</td><td>结果 &lt; 3</td></tr>" +
        "<tr><td>复核</td><td></td></tr></tbody></table>",
    ),
  });
  if (!result.ok) return;
  expect(validateSectionHtml(result.html)).toMatchObject({
    ok: true,
    blocks: [
      { kind: "p" },
      { kind: "table", table: { columns: 2, rows: 2 } },
      { kind: "ul" },
    ],
  });
});

test.each([
  [2, ["前文没有空行", ...tableLines]],
  [1, ["表：", ...tableLines.slice(1)]],
  [2, ["表：测试表", "| | 记录 |", ...tableLines.slice(2)]],
  [3, ["表：测试表", tableLines[1], "| :--- | ---: |", tableLines[3]]],
  [4, ["表：测试表", ...tableLines.slice(1, 3), "| 一列 |"]],
  [4, ["表：测试表", ...tableLines.slice(1, 3), "| \\| 无法转换 | 文本 |"]],
  [4, ["表：测试表", ...tableLines.slice(1, 3), "| 文本 | \u0000 |"]],
  [3, tableLines.slice(0, 3)],
  [6, [...tableLines, "后文没有空行"]],
])("拒绝表格第 %i 行的问题并保留具体位置", (line, lines) => {
  expect(convertSectionMarkdown(lines.join("\n"), "table-test")).toMatchObject({
    ok: false,
    issue: { code: "syntax", line },
  });
});

test("配图占位文本与识别规则共用同一写法", () => {
  expect(figurePlaceholderText("巡检路线图")).toBe("【配图占位：巡检路线图】");
  expect(figurePlaceholderText("")).toBe("【配图占位】");
  expect(isFigurePlaceholder(" 【配图占位：巡检路线图】 ")).toBe(true);
  expect(isFigurePlaceholder("【配图占位】")).toBe(true);
  expect(isFigurePlaceholder("见【配图占位】后核对")).toBe(false);
  expect(isFigurePlaceholder("【配图占位：巡检】路线图】")).toBe(false);
  expect(isFigurePlaceholder("巡检路线图")).toBe(false);
});

const figureLines = [
  "图：巡检路线示意",
  "生成：mermaid",
  "尺寸：wide",
  "适应：contain",
  "提示：graph TD; A[巡检]-->B[复核];",
];

test("将行式配图块转换为经过校验的 figure 区块，图注同时作为图片说明", () => {
  const input = ["如下示意。", "", ...figureLines, "", "- 归档"].join("\n");
  const result = convertSectionMarkdown(input, "fig");
  expect(result).toEqual({
    ok: true,
    html: [
      '<!-- yibiao:block -->\n<p id="fig-b1">如下示意。</p>',
      '<!-- yibiao:block -->\n<figure id="fig-b2" data-yb-generation="mermaid" data-yb-size="wide" data-yb-fit="contain">' +
        '<template data-yb-role="prompt">graph TD; A[巡检]--&gt;B[复核];</template>' +
        '<img alt="巡检路线示意">' +
        "<figcaption>巡检路线示意</figcaption></figure>",
      '<!-- yibiao:block -->\n<ul id="fig-b3"><li>归档</li></ul>',
    ].join("\n\n"),
  });
  if (!result.ok) return;
  expect(validateSectionHtml(result.html)).toMatchObject({
    ok: true,
    blocks: [
      { kind: "p" },
      { kind: "figure", figure: { generation: "mermaid", assetRef: null } },
      { kind: "ul" },
    ],
  });
});

test("图注里的引号写成字符引用后仍能通过校验", () => {
  const input = ["图：他说\"你好\"与'引号'", ...figureLines.slice(1)].join(
    "\n",
  );
  expect(convertSectionMarkdown(input, "fig")).toMatchObject({
    ok: true,
    html: expect.stringContaining(
      '<img alt="他说&quot;你好&quot;与&apos;引号&apos;">',
    ),
  });
});

test("程序写入的资源编号随 Markdown 往返保留", () => {
  const assetId = "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f";
  const input = [
    ...figureLines.slice(0, 4),
    `资源：${assetId}`,
    figureLines[4],
  ].join("\r\n");
  expect(convertSectionMarkdown(input, "fig")).toMatchObject({
    ok: true,
    html: expect.stringContaining(
      `<img alt="巡检路线示意" data-yb-asset-ref="${assetId}">`,
    ),
  });
});

test.each([
  [2, ["正文段落", ...figureLines]],
  [1, ["图：", ...figureLines.slice(1)]],
  [1, ["图：**加粗**", ...figureLines.slice(1)]],
  [1, [...figureLines.slice(0, 2), ...figureLines.slice(3)]],
  [2, [figureLines[0], "生成：library", ...figureLines.slice(2)]],
  [3, [...figureLines.slice(0, 2), "尺寸：huge", ...figureLines.slice(3)]],
  [4, [...figureLines.slice(0, 3), "适应：fill", ...figureLines.slice(4)]],
  [5, [...figureLines.slice(0, 4), "提示：  "]],
  [5, [...figureLines.slice(0, 4), "提示：控制码 \u0000"]],
  [
    3,
    [
      figureLines[0],
      "生成：mermaid",
      "生成：ai_image",
      ...figureLines.slice(2),
    ],
  ],
  [5, [...figureLines.slice(0, 4), "资源：not-an-id"]],
  [2, [figureLines[0], "生成: mermaid", ...figureLines.slice(2)]],
  [6, [...figureLines, "后文没有空行"]],
])("拒绝配图第 %i 行的问题并保留具体位置", (line, lines) => {
  expect(convertSectionMarkdown(lines.join("\n"), "fig")).toMatchObject({
    ok: false,
    issue: { code: "syntax", line },
  });
});

const assetA = "0f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f";
const assetB = "1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d";
const secondFigureLines = [
  "图：厂区鸟瞰",
  "生成：ai_image",
  "尺寸：square",
  "适应：cover",
  "提示：厂区鸟瞰",
];

test("读取配图块的行号、块尾和已写的资源编号", () => {
  const markdown = [
    "见下图。",
    "",
    ...figureLines,
    "",
    ...secondFigureLines.slice(0, 4),
    `资源：${assetA}`,
    secondFigureLines[4],
    "",
    "以上。",
  ].join("\n");
  expect(readMarkdownFigureBlocks(markdown)).toEqual([
    { line: 3, end: 7, assetId: null },
    { line: 9, end: 14, assetId: assetA },
  ]);
});

test("按出现顺序给未绑定的配图块补写资源编号，其余内容和换行符原样保留", () => {
  const markdown = [
    "见下图。",
    "",
    ...figureLines,
    "",
    ...secondFigureLines.slice(0, 4),
    `资源：${assetA}`,
    secondFigureLines[4],
    "",
    "以上。",
  ].join("\r\n");
  const written = writeMarkdownFigureAssets(markdown, [assetB]);
  expect(written).toBe(
    [
      "见下图。",
      "",
      ...figureLines,
      `资源：${assetB}`,
      "",
      ...secondFigureLines.slice(0, 4),
      `资源：${assetA}`,
      secondFigureLines[4],
      "",
      "以上。",
    ].join("\r\n"),
  );
  // 已绑定的块不再写，编号数量对不上时拒绝。
  expect(writeMarkdownFigureAssets(written, [])).toBe(written);
  expect(() => writeMarkdownFigureAssets(markdown, [])).toThrow(
    "配图块与资源编号数量不一致",
  );
  expect(() => writeMarkdownFigureAssets(markdown, [assetA, assetB])).toThrow(
    "配图块与资源编号数量不一致",
  );
  // 补写后的 Markdown 仍能转换，编号进入图片标签。
  expect(convertSectionMarkdown(written, "fig")).toMatchObject({
    ok: true,
    html: expect.stringContaining(
      `<img alt="巡检路线示意" data-yb-asset-ref="${assetB}">`,
    ),
  });
});

test("配图块在文末且没有换行符时，新行自带换行", () => {
  const markdown = ["见下图。", "", ...figureLines].join("\n");
  expect(readMarkdownFigureBlocks(markdown)).toEqual([
    { line: 3, end: 7, assetId: null },
  ]);
  const written = writeMarkdownFigureAssets(markdown, [assetB]);
  expect(written).toBe(
    ["见下图。", "", ...figureLines, `资源：${assetB}`].join("\n"),
  );
  expect(readMarkdownFigureBlocks(written)).toEqual([
    { line: 3, end: 8, assetId: assetB },
  ]);
});

test("表题后可留空行，错误仍按输入行号定位", () => {
  const lines = [tableLines[0], "", "  ", ...tableLines.slice(1)];
  expect(convertSectionMarkdown(lines.join("\n"), "demo")).toEqual(
    convertSectionMarkdown(tableLines.join("\n"), "demo"),
  );
  lines[4] = "| --- |";
  expect(convertSectionMarkdown(lines.join("\n"), "demo")).toMatchObject({
    ok: false,
    issue: { line: 5 },
  });
});
