import type {
  OutlineScoreMappings,
  WritingOutlineNode,
} from "@chengtou/contracts";
import { describe, expect, test } from "vitest";
import { findOutlineReviewIssues } from "../../apps/desktop/src/main/modules/outline/outline-review-checks";

type CoverageItem = OutlineScoreMappings["items"][number];

function node(
  id: string,
  number: string,
  title: string,
  depth: 1 | 2 | 3,
  rootId = id,
): WritingOutlineNode {
  return {
    id,
    title,
    rootId,
    number,
    depth,
    isLeaf: depth === 3,
    needsReview: false,
  };
}

const mapped = (scoreId: string, chapterId: string): CoverageItem => ({
  scoreId,
  decision: { kind: "chapter", chapterId },
  status: "mapped",
});

function issues(
  nodes: WritingOutlineNode[],
  coverage: CoverageItem[] = [],
  scoreNames: [string, string][] = [],
) {
  return findOutlineReviewIssues({
    nodes,
    coverage,
    scoreNames: new Map(scoreNames),
  });
}

describe("目录审核程序检查", () => {
  test("未覆盖的技术评分按项列出，已映射和不适用的不报", () => {
    const found = issues(
      [node("a", "1", "技术方案", 1)],
      [
        mapped("s-1", "a"),
        {
          scoreId: "s-2",
          decision: { kind: "not_applicable", reason: "不适用" },
          status: "not_applicable",
        },
        { scoreId: "s-3", decision: null, status: "unmapped" },
        {
          scoreId: "s-4",
          decision: { kind: "chapter", chapterId: "gone" },
          status: "chapter_excluded",
        },
      ],
      [
        ["s-3", "应急响应评分"],
        ["s-4", "节能评分"],
      ],
    );
    expect(
      found
        .filter(({ code }) => code === "score_uncovered")
        .map(({ code, severity, message }) => [code, severity, message]),
    ).toEqual([
      [
        "score_uncovered",
        "error",
        "技术评分「应急响应评分」尚未映射到拟导出的章节。",
      ],
      [
        "score_uncovered",
        "error",
        "技术评分「节能评分」原映射章节已移出或属性不接受技术评分。",
      ],
    ]);
  });

  test("没有子目录的章节按是否挂评分区分轻重", () => {
    const found = issues(
      [
        node("a", "1", "技术方案", 1),
        node("b", "2", "服务承诺", 1),
        node("c", "3", "投标函", 1),
        node("c-1", "3.1", "投标函格式", 2, "c"),
      ],
      [mapped("s-1", "a")],
      [["s-1", "技术评分"]],
    );
    expect(
      found.map(({ code, severity, nodeId, message }) => ({
        code,
        severity,
        nodeId,
        message,
      })),
    ).toEqual([
      {
        code: "chapter_without_sections",
        severity: "warning",
        nodeId: "a",
        message:
          "「1 技术方案」映射了 1 项技术评分，但没有二三级小节，评分响应只能整章写作。",
      },
      {
        code: "chapter_without_sections",
        severity: "suggestion",
        nodeId: "b",
        message: "「2 服务承诺」没有二三级小节，正文将按整章写作。",
      },
    ]);
  });

  test("同级重复标题逐个列出，不同父节点下的同名标题不报", () => {
    const found = issues([
      node("a", "1", "技术方案", 1),
      node("a-1", "1.1", "服务 措施", 2, "a"),
      node("a-2", "1.2", "服务措施", 2, "a"),
      node("b", "2", "服务方案", 1),
      node("b-1", "2.1", "服务措施", 2, "b"),
    ]);
    expect(
      found.map(({ code, nodeId, message }) => [code, nodeId, message]),
    ).toEqual([
      [
        "duplicate_title",
        "a-1",
        "「1.1 服务 措施」与同级「1.2 服务措施」标题重复。",
      ],
      [
        "duplicate_title",
        "a-2",
        "「1.2 服务措施」与同级「1.1 服务 措施」标题重复。",
      ],
    ]);
  });

  test("标题自带编号按前缀提示，数字开头的非编号标题不报", () => {
    const titles = [
      "1.1 项目概况",
      "第三章 服务方案",
      "（一）投标函",
      "一、投标函",
      "3 巡查制度",
      "2024年度运维方案",
      "项目理解与需求分析",
    ];
    const found = issues(
      titles.map((title, index) =>
        node("n" + index, String(index + 1), title, 1),
      ),
    );
    expect(
      found
        .filter(({ code }) => code === "numbering_prefix")
        .map(({ nodeId, message }) => [nodeId, message]),
    ).toEqual([
      ["n0", "「1 1.1 项目概况」标题自带编号「1.1」，会与自动编号叠加。"],
      ["n1", "「2 第三章 服务方案」标题自带编号「第三章」，会与自动编号叠加。"],
      ["n2", "「3 （一）投标函」标题自带编号「（一）」，会与自动编号叠加。"],
      ["n3", "「4 一、投标函」标题自带编号「一、」，会与自动编号叠加。"],
      ["n4", "「5 3 巡查制度」标题自带编号「3」，会与自动编号叠加。"],
    ]);
  });

  test("意见标识由检查项和触发内容决定，默认待处理", () => {
    const nodes = [node("a", "1", "技术方案", 1)];
    const first = issues(nodes, [mapped("s-1", "a")]);
    const again = issues(nodes, [mapped("s-1", "a")]);
    expect(first.map(({ id }) => id)).toEqual(again.map(({ id }) => id));
    expect(first.every(({ disposition }) => disposition === "open")).toBe(true);
    expect(first[0].id).not.toBe(issues(nodes, [mapped("s-2", "a")])[0].id);
    expect(new Set(first.map(({ id }) => id)).size).toBe(first.length);
  });
});
