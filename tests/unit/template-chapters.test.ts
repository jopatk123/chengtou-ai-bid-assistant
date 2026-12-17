import { expect, test } from "vitest";
import type { SourceBlock } from "@chengtou/contracts";
import {
  chaptersFromBlocks,
  matchOutlineChapter,
  normalizeHeading,
  PREAMBLE_TITLE,
} from "../../apps/desktop/src/main/modules/template/template-chapters";

function block(
  kind: SourceBlock["kind"],
  text: string,
  ordinal = 0,
): SourceBlock {
  return { ordinal, kind, text };
}

test("按标题块切章，标题前的封面单独成章", () => {
  const blocks = [
    block("paragraph", "投标文件", 0),
    block("paragraph", "项目名称：", 1),
    block("heading", "投标函", 2),
    block("paragraph", "致：采购人", 3),
    block("heading", "法定代表人身份证明", 4),
    block("table", "姓名 | 职务", 5),
  ];
  expect(chaptersFromBlocks(blocks, "底稿")).toEqual([
    { title: PREAMBLE_TITLE, startBlock: 0, endBlock: 2 },
    { title: "投标函", startBlock: 2, endBlock: 4 },
    { title: "法定代表人身份证明", startBlock: 4, endBlock: 6 },
  ]);
});

test("没有标题时整份底稿算一章，用项目名兜底", () => {
  const blocks = [block("paragraph", "正文", 0)];
  expect(chaptersFromBlocks(blocks, "某项目")).toEqual([
    { title: "某项目", startBlock: 0, endBlock: 1 },
  ]);
});

test("标题规范化去掉章节编号、括号序号与空白", () => {
  expect(normalizeHeading("第三章 投标文件格式")).toBe("投标文件格式");
  expect(normalizeHeading("一、投标函")).toBe("投标函");
  expect(normalizeHeading("（二）法定代表人身份证明")).toBe(
    "法定代表人身份证明",
  );
  expect(normalizeHeading("1.2 商务部分")).toBe("商务部分");
  expect(normalizeHeading("  投标函：")).toBe("投标函");
});

test("底稿章节优先按同名匹配，其次按包含关系，都不中返回空", () => {
  const nodes = [
    { id: "root-a", title: "投标函" },
    { id: "root-b", title: "商务部分" },
    { id: "root-c", title: "技术方案" },
  ];
  expect(matchOutlineChapter("第三章 投标函", nodes)).toBe("root-a");
  expect(matchOutlineChapter("商务部分的组成", nodes)).toBe("root-b");
  expect(matchOutlineChapter("资格证明文件", nodes)).toBeNull();
});

test("跳过索引，按手工编号识别正文表单", () => {
  const blocks = [
    "封面格式",
    "索引",
    "一、投标函",
    "二、资信证明",
    "一、投标函",
    "投标人：",
    "二、资信证明",
    "二-1单位授权书（若有）",
  ].map((t) => block("paragraph", t));
  expect(chaptersFromBlocks(blocks, "底稿").map((c) => c.startBlock)).toEqual([
    0, 4, 6, 7,
  ]);
});

test("分包意向协议的内部条款随同一表单核对", () => {
  const blocks = [
    "二-11分包意向协议（若有）",
    "一、分包标的",
    "二、分包合同金额占比",
    "三、其他条款",
    "乙方：",
    "二-12其他资格证明文件",
  ].map((t) => block("paragraph", t));
  expect(chaptersFromBlocks(blocks, "底稿").map((c) => c.startBlock)).toEqual([
    0, 5,
  ]);
});
