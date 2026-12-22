import type { SourceBlock, WorkingCopy } from "@chengtou/contracts";
import { expect, test } from "vitest";
import { extractOutlineCandidates } from "../../apps/desktop/src/main/modules/outline/outline-candidates";

test("一级候选依原文排序，同名章节保留独立出处，子标题和断点后的章节不串入", () => {
  const h = (ordinal: number, level: number, text: string): SourceBlock => ({
    ordinal,
    level,
    text,
    kind: "heading",
  });
  const p = (ordinal: number, text: string): SourceBlock => ({
    ordinal,
    text,
    kind: "paragraph",
  });
  const file = (id: string, blocks: SourceBlock[]) => ({
    id,
    name: id,
    generation: 2,
    blocks,
  });
  const copy: WorkingCopy = {
    name: "乙",
    scopeId: "B",
    revision: "1",
    addendumDecisions: [],
    files: [
      file("a", [
        h(0, 1, "采购需求"),
        h(1, 2, "服务范围"),
        h(2, 1, "第六章 投标文件格式"),
        p(3, "第一章 投标函\n第二章 报价表"),
        h(4, 2, "技术部分"),
        h(5, 3, "人员"),
        p(6, "第一章 不属于一级目录"),
        h(7, 2, "服务方案"),
        h(8, 1, "合同条款"),
        h(9, 2, "交付"),
        h(10, 1, "响应文件格式"),
        h(12, 2, "已越过断点"),
        h(13, 1, "投标文件格式"),
      ]),
      file("b", [
        h(14, 2, "不继承上一文件"),
        h(15, 1, "响应文件格式"),
        h(16, 2, "服务方案"),
      ]),
    ],
  };
  const result = extractOutlineCandidates(copy);
  expect(result.map((c) => c.title)).toEqual([
    "第一章 投标函",
    "第二章 报价表",
    "技术部分",
    "服务方案",
    "服务方案",
  ]);
  expect(new Set(result.map((c) => c.id)).size).toBe(result.length);
  expect(result.map((c) => c.source.ordinal)).toEqual([3, 3, 4, 7, 16]);
});

test("投标文件格式章的索引条目作为一级候选，子项和后续正文不串入", () => {
  const h = (ordinal: number, level: number, text: string): SourceBlock => ({
    ordinal,
    level,
    text,
    kind: "heading",
  });
  const p = (ordinal: number, text: string): SourceBlock => ({
    ordinal,
    text,
    kind: "paragraph",
  });
  const copy: WorkingCopy = {
    revision: "1",
    scopeId: "whole",
    name: "真实写法",
    addendumDecisions: [],
    files: [
      {
        id: "f",
        name: "招标文件.docx",
        generation: 1,
        blocks: [
          h(0, 1, "第七章 投标文件格式"),
          p(1, "编制说明"),
          p(2, "索引"),
          p(3, "一、投标函"),
          p(4, "二、投标人的资格及资信证明文件"),
          p(5, "三、投标保证金"),
          p(6, "一、投标函"),
          p(7, "※注意：资格部分不得出现报价"),
          p(8, "致：（采购人）"),
        ],
      },
    ],
  };
  const candidates = extractOutlineCandidates(copy);
  expect(candidates.map(({ title }) => title)).toEqual([
    "一、投标函",
    "二、投标人的资格及资信证明文件",
    "三、投标保证金",
  ]);
  // 出处指向索引条目本身，不在后面的正文重复条目上。
  expect(candidates.map(({ source }) => source.ordinal)).toEqual([3, 4, 5]);
});
