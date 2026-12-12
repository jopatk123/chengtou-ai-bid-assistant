import { createHash } from "node:crypto";
import type {
  OutlineReviewIssue,
  OutlineScoreMappings,
  WritingOutlineNode,
} from "@chengtou/contracts";

type CoverageItem = OutlineScoreMappings["items"][number];

export interface OutlineReviewInput {
  nodes: readonly WritingOutlineNode[];
  coverage: readonly CoverageItem[];
  scoreNames: ReadonlyMap<string, string>;
}

type Finding = Omit<OutlineReviewIssue, "id" | "disposition"> & {
  detail: string;
};

/** 标题自带的章节编号；目录编号由程序计算，保留前缀会与导出编号叠加。 */
const numberingPrefix =
  /^(?:第[一二三四五六七八九十百零〇0-9]+[章节篇部分][ \t]*|[（(][一二三四五六七八九十0-9]+[)）][ \t]*|[一二三四五六七八九十]+[、.．][ \t]*|[0-9]+(?:(?:[.．、][0-9]+)+[.．、)）]?|[.．、)）]|[ \t]+)[ \t]*)/u;

/** 意见标识：检查项、节点和触发内容；目录改动后旧处理记录不再命中。 */
export function outlineReviewIssueId(
  code: string,
  nodeId: string,
  detail: string,
) {
  return createHash("sha256")
    .update([code, nodeId, detail].join("\u0000"))
    .digest("hex")
    .slice(0, 16);
}

function label(node: WritingOutlineNode) {
  return "「" + node.number + " " + node.title + "」";
}

function parentNumber(number: string) {
  return number.split(".").slice(0, -1).join(".");
}

function comparableTitle(title: string) {
  return title.replace(/\s+/gu, "").toLowerCase();
}

function scoreUncovered(input: OutlineReviewInput): Finding[] {
  return input.coverage.flatMap((item) => {
    if (item.status !== "unmapped" && item.status !== "chapter_excluded")
      return [];
    const name = input.scoreNames.get(item.scoreId)?.trim() || item.scoreId;
    return [
      {
        checker: "program",
        severity: "error",
        code: "score_uncovered",
        message:
          item.status === "unmapped"
            ? "技术评分「" + name + "」尚未映射到拟导出的章节。"
            : "技术评分「" + name + "」原映射章节已移出或属性不接受技术评分。",
        proposal: "在「目录评分依据」中映射到章节，或填写不适用理由。",
        detail: item.scoreId + ":" + item.status,
      } satisfies Finding,
    ];
  });
}

function chaptersWithoutSections(input: OutlineReviewInput): Finding[] {
  const roots = input.nodes.filter(({ depth }) => depth === 1);
  const withChildren = new Set(
    input.nodes.filter(({ depth }) => depth > 1).map(({ rootId }) => rootId),
  );
  return roots.flatMap((root) => {
    if (withChildren.has(root.id)) return [];
    const mapped = input.coverage
      .filter(
        ({ decision }) =>
          decision?.kind === "chapter" && decision.chapterId === root.id,
      )
      .map(({ scoreId }) => scoreId)
      .sort();
    return [
      {
        checker: "program",
        severity: mapped.length ? "warning" : "suggestion",
        code: "chapter_without_sections",
        message: mapped.length
          ? label(root) +
            "映射了 " +
            mapped.length +
            " 项技术评分，但没有二三级小节，评分响应只能整章写作。"
          : label(root) + "没有二三级小节，正文将按整章写作。",
        proposal: "在「二三级目录」中为本章补充写作小节，或确认按整章写作。",
        nodeId: root.id,
        number: root.number,
        title: root.title,
        detail: mapped.join(","),
      } satisfies Finding,
    ];
  });
}

function duplicateTitles(input: OutlineReviewInput): Finding[] {
  const groups = new Map<string, WritingOutlineNode[]>();
  for (const node of input.nodes) {
    const key =
      parentNumber(node.number) + "\u0000" + comparableTitle(node.title);
    groups.set(key, [...(groups.get(key) ?? []), node]);
  }
  return [...groups.values()].flatMap((group) =>
    group.length < 2
      ? []
      : group.map((node, index) => {
          const other = group[index === 0 ? 1 : 0];
          return {
            checker: "program",
            severity: "error",
            code: "duplicate_title",
            message: label(node) + "与同级" + label(other) + "标题重复。",
            proposal: "修改其中一个标题，同级重复标题无法区分评分响应。",
            nodeId: node.id,
            number: node.number,
            title: node.title,
            detail: other.id,
          } satisfies Finding;
        }),
  );
}

function numberingPrefixes(input: OutlineReviewInput): Finding[] {
  return input.nodes.flatMap((node) => {
    const prefix = numberingPrefix.exec(node.title)?.[0];
    if (!prefix) return [];
    return [
      {
        checker: "program",
        severity: "warning",
        code: "numbering_prefix",
        message:
          label(node) +
          "标题自带编号「" +
          prefix.trim() +
          "」，会与自动编号叠加。",
        proposal: "去掉标题开头的编号，编号由目录按层级自动计算。",
        nodeId: node.id,
        number: node.number,
        title: node.title,
        detail: prefix.trim(),
      } satisfies Finding,
    ];
  });
}

/** 程序检查：层级、叶子数和评分覆盖；不含可自动应用的改动。 */
export function findOutlineReviewIssues(
  input: OutlineReviewInput,
): OutlineReviewIssue[] {
  return [
    ...scoreUncovered(input),
    ...chaptersWithoutSections(input),
    ...duplicateTitles(input),
    ...numberingPrefixes(input),
  ].map(({ detail, ...finding }) => ({
    ...finding,
    id: outlineReviewIssueId(finding.code, finding.nodeId ?? "", detail),
    disposition: "open" as const,
  }));
}
