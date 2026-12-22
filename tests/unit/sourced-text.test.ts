import { expect, test } from "vitest";
import type { SourceBlock, WorkingCopy } from "@chengtou/contracts";
import { extractSourcedText } from "../../apps/desktop/src/main/modules/analysis/sourced-text";

function scope(blocks: SourceBlock[]): WorkingCopy {
  return {
    revision: "r",
    name: "一标",
    scopeId: "1",
    addendumDecisions: [],
    files: [{ id: "f", name: "招标.docx", generation: 1, blocks }],
  };
}

const p = (ordinal: number, text: string): SourceBlock => ({
  ordinal,
  kind: "paragraph",
  text,
});

test("段落形式的带编号标题也能开启小节，遇同级小节结束", () => {
  const clauses = extractSourcedText(
    scope([
      p(0, "一、项目概况（采购标的）"),
      p(1, "本项目采购近海雷达监测数据服务。"),
      p(2, "服务地点为连江筱埕定海沿岸。"),
      p(3, "二、技术和服务要求"),
      p(4, "带★标示的为必须满足内容。"),
    ]),
    ["项目概况"],
    "项目概述",
  );
  expect(clauses.map(({ text }) => text)).toEqual([
    "本项目采购近海雷达监测数据服务。",
    "服务地点为连江筱埕定海沿岸。",
  ]);
  // 出处仍是原文块，供界面定位。
  expect(clauses[0].source).toMatchObject({ ordinal: 1, fileId: "f" });
});

test("标题样式与「10.1 投标文件的编制」这类编号都认，正文段落不会误开新节", () => {
  const clauses = extractSourcedText(
    scope([
      { ordinal: 0, kind: "heading", level: 2, text: "10.1 投标文件的编制" },
      p(1, "（1）投标人应先仔细阅读招标文件的全部内容。"),
      p(2, "（2）投标文件应按本章规定编制组成部分。"),
      p(3, "10.2 投标文件的递交"),
      p(4, "投标人应在截止时间前递交。"),
    ]),
    ["投标文件的编制"],
    "响应文件要求",
  );
  expect(clauses.map(({ text }) => text)).toEqual([
    "（1）投标人应先仔细阅读招标文件的全部内容。",
    "（2）投标文件应按本章规定编制组成部分。",
  ]);
});

test("表格里的标签按行取值，缺失时报错", () => {
  const clauses = extractSourcedText(
    scope([
      {
        ordinal: 0,
        kind: "table",
        text: "",
        rows: [
          ["项目名称", "某某项目"],
          ["项目概况", "建设内容包括雷达站"],
        ],
      },
    ]),
    ["项目概况"],
    "项目概述",
  );
  expect(clauses.map(({ text }) => text)).toEqual(["建设内容包括雷达站"]);
  expect(() =>
    extractSourcedText(scope([p(0, "无关段落。")]), ["项目概况"], "项目概述"),
  ).toThrow("未提取");
});

test("PDF 中文大节内保留被识别成标题的数字条款，同级边界和断点仍有效", () => {
  const blocks = [
    "三、响应文件的编制",
    "10.1.文件须包含技术部分",
    "19.2.1响应文件要求签名",
    "四、响应文件的递交",
    "20.1递交时间",
  ].map((text, ordinal): SourceBlock => ({
    ordinal,
    kind: "heading",
    page: 2,
    text,
  }));
  expect(
    extractSourcedText(scope(blocks), ["响应文件的编制"], "响应要求").map(
      (x) => x.source.ordinal,
    ),
  ).toEqual([1, 2]);
});
