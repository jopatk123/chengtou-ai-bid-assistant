import { describe, expect, test } from "vitest";
import {
  canonicalIdeographs,
  groupLines,
  headingLevel,
  isPageNumberLine,
  layoutBlocks,
  type PdfTextItem,
  type PdfLine,
} from "../../apps/desktop/src/main/infra/content/pdf-text-layout";

function item(
  text: string,
  x: number,
  y: number,
  width = text.length * 12,
  height = 12,
): PdfTextItem {
  return { text, x, y, width, height };
}

function line(text: string, x: number, y: number, right: number): PdfLine {
  return { text, x, y, right, height: 12 };
}

describe("PDF 文字片段分行", () => {
  test("同一基线按横坐标拼接，汉字之间不补空格", () => {
    expect(
      groupLines([item("招标", 36, 700, 24), item("公告", 60, 700, 24)]),
    ).toEqual([{ text: "招标公告", x: 36, right: 84, y: 700, height: 12 }]);
  });

  test("西文片段按间隙补空格，不同基线分行且自上而下", () => {
    const lines = groupLines([
      item("Value", 100, 700, 48),
      item("Bid", 10, 712, 20),
      item("Price", 160, 700, 40),
    ]);
    expect(lines.map(({ y, text }) => [y, text])).toEqual([
      [712, "Bid"],
      [700, "Value Price"],
    ]);
  });

  test("空白片段不参与分行", () => {
    expect(
      groupLines([item("  ", 10, 700), item("正文", 10, 690)]),
    ).toHaveLength(1);
  });
});

describe("PDF 标题与页码判定", () => {
  test("康熙部首与兼容汉字还原成常用字，全角标点不动", () => {
    // 康熙部首区：NFKC 与等价表都能还原。
    expect(canonicalIdeographs("第⼀章 项⽬")).toBe("第一章 项目");
    // 部首补充区没有 NFKC 映射，只能靠等价表。
    expect(canonicalIdeographs("⼈⺠币、⻅")).toBe("人民币、见");
    expect(canonicalIdeographs("（一）资格要求，共 3 项。")).toBe(
      "（一）资格要求，共 3 项。",
    );
  });

  test("章、节、条与中文编号按层级识别", () => {
    expect(headingLevel("第一章 招标公告")).toBe(1);
    expect(headingLevel("第二节 投标人须知")).toBe(2);
    expect(headingLevel("第二标段：管网维护")).toBe(2);
    expect(headingLevel("一、项目概况")).toBe(2);
    expect(headingLevel("（一）资格要求")).toBe(3);
    expect(headingLevel("2.1 项目名称")).toBe(2);
  });

  test("成句、过长或空白的行不当标题", () => {
    expect(
      headingLevel("2.1 投标人应具备独立法人资格，并具有有效的营业执照。"),
    ).toBeUndefined();
    expect(headingLevel("一、".repeat(30))).toBeUndefined();
    expect(headingLevel("")).toBeUndefined();
  });

  test("页码行不算正文", () => {
    expect(isPageNumberLine("第 3 页 共 20 页")).toBe(true);
    expect(isPageNumberLine("12")).toBe(true);
    expect(isPageNumberLine("— 8 —")).toBe(true);
    expect(isPageNumberLine("第 3 章 投标人须知")).toBe(false);
  });
});

describe("PDF 行拼段落", () => {
  test("上一行排满时把下一行接进同一段", () => {
    const blocks = layoutBlocks([
      line(
        "本项目为示例市政照明运维服务项目，服务期限为十二个月，投标人",
        40,
        700,
        520,
      ),
      line("应在投标截止时间前递交投标文件。", 40, 680, 300),
    ]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      ordinal: 0,
      kind: "paragraph",
      text: "本项目为示例市政照明运维服务项目，服务期限为十二个月，投标人应在投标截止时间前递交投标文件。",
    });
  });

  test("标题独占一块，缩进和空行都断开段落", () => {
    const blocks = layoutBlocks([
      line("第一章 招标公告", 40, 720, 180),
      line("本项目已具备招标条件。", 40, 700, 520),
      line("现对该项目进行公开招标。", 40, 680, 260),
      line("投标人须知如下。", 64, 660, 160),
    ]);
    expect(blocks.map(({ kind, level, text }) => [kind, level, text])).toEqual([
      ["heading", 1, "第一章 招标公告"],
      [
        "paragraph",
        undefined,
        "本项目已具备招标条件。现对该项目进行公开招标。",
      ],
      ["paragraph", undefined, "投标人须知如下。"],
    ]);
  });

  test("页脚页码被丢弃，块序号连续", () => {
    const blocks = layoutBlocks([
      line("第二章 投标人须知", 40, 720, 190),
      line("投标保证金为人民币五万元。", 40, 700, 300),
      line("第 2 页 共 8 页", 300, 40, 380),
    ]);
    expect(blocks.map(({ ordinal, kind }) => [ordinal, kind])).toEqual([
      [0, "heading"],
      [1, "paragraph"],
    ]);
  });

  test("正文数字不能被当作页脚，标段前缀也能成为标题", () => {
    const blocks = layoutBlocks([
      line("标段一：服务", 40, 720, 160),
      line("最高限价（万元）", 40, 680, 180),
      line("1200", 40, 630, 100),
      line("其他要求见附件。", 40, 570, 180),
      line("2", 300, 40, 310),
    ]);
    expect(layoutBlocks([line("1200", 40, 600, 100)])[0].text).toBe("1200");
    expect(blocks[0]).toMatchObject({ kind: "heading", level: 2 });
    expect(blocks.map((block) => block.text)).toEqual([
      "标段一：服务",
      "最高限价（万元）",
      "1200",
      "其他要求见附件。",
    ]);
  });

  test("没有内容时不产生块", () => {
    expect(layoutBlocks([line("第 1 页", 300, 40, 340)])).toEqual([]);
  });
});
