import { describe, expect, it } from "vitest";
import {
  findNode,
  flattenTree,
  numberedTitles,
  totalTargetWords,
  totalWords,
} from "../../../apps/desktop/src/renderer/features/workbench/outline";
import type { OutlineNode } from "../../../apps/desktop/src/renderer/queries/viewModels";

const tree: OutlineNode[] = [
  {
    id: "a",
    title: "甲",
    mode: "ai",
    status: "draft",
    included: true,
    children: [
      {
        id: "a1",
        title: "甲一",
        mode: "ai",
        status: "draft",
        words: 100,
        targetWords: 120,
      },
      {
        id: "a2",
        title: "甲二",
        mode: "ai",
        status: "draft",
        children: [
          {
            id: "a21",
            title: "甲二一",
            mode: "ai",
            status: "edited",
            words: 50,
            targetWords: 80,
          },
        ],
      },
    ],
  },
  {
    id: "b",
    title: "乙",
    mode: "manual",
    status: "not_started",
    included: false,
  },
];

describe("目录树工具", () => {
  it("编号按树顺序计算", () => {
    const titles = numberedTitles(tree);
    expect(titles.get("a21")).toBe("1.2.1 甲二一");
    expect(titles.get("b")).toBe("2 乙");
  });

  it("字数与目标字数自下而上汇总", () => {
    expect(totalWords(tree[0]!)).toBe(150);
    expect(totalTargetWords(tree[0]!)).toBe(200);
    expect(totalTargetWords(tree[1]!)).toBe(0);
  });

  it("展开时继承一级章节的拟导出状态，折叠节点不展开子树", () => {
    expect(
      flattenTree(tree).map((row) => [row.number, row.depth, row.included]),
    ).toEqual([
      ["1", 0, true],
      ["1.1", 1, true],
      ["1.2", 1, true],
      ["1.2.1", 2, true],
      ["2", 0, false],
    ]);
    expect(
      flattenTree(tree, new Set(["a2"])).map((row) => row.node.id),
    ).toEqual(["a", "a1", "a2", "b"]);
  });

  it("按 ID 查找任意层级节点", () => {
    expect(findNode(tree, "a21")?.title).toBe("甲二一");
    expect(findNode(tree, "missing")).toBeUndefined();
    expect(findNode(tree, undefined)).toBeUndefined();
  });
});
