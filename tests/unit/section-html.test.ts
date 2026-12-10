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
  expect(result.paragraphs.map(({ id }) => id)).toEqual([
    "s1_first",
    "s1-second",
  ]);
  expect(
    result.paragraphs.map(({ start, end }) => input.slice(start, end)),
  ).toEqual([a.split("\n")[1], b.split("\n")[1]]);
});

test.each([
  ["empty", " \t\r\n"],
  ["marker", '<p id="p1">正文</p>'],
  ["marker", marker + '<p id="p1">正文</p>'],
  ["marker", block("p1", "首段") + "\n\n无块标记"],
  ["separator", block("p1", "首段") + "\n" + block("p2", "次段")],
  ["duplicate_id", block("p1", "首段") + "\n\n" + block("p1", "次段")],
  ["paragraph", block("1p", "正文")],
  ["paragraph", block("p".repeat(65), "正文")],
  ["paragraph", marker + '\n<p id="p1" class="wide">正文</p>'],
  ["paragraph", marker + '\n<ul id="p1"><li>清单</li></ul>'],
  ["paragraph", marker + '\n<table id="p1"></table>'],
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
  expect(result).not.toHaveProperty("paragraphs");
});
