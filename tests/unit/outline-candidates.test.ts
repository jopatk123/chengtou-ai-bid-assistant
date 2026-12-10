import type { SourceBlock, WorkingCopy } from "@chengtou/contracts";
import { expect, test } from "vitest";
import { extractOutlineCandidates } from "../../apps/desktop/src/main/outline-candidates";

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
