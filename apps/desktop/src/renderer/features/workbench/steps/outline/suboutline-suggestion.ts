import type { SuboutlineEditNode } from "@chengtou/contracts";

export function suggestSuboutline(
  targetWords: number,
  wordsPerLeaf: number,
  scoreTitles: string[],
  confirmed: readonly SuboutlineEditNode[] = [],
): { nodes: SuboutlineEditNode[]; leaves: number } | null {
  if (
    !Number.isSafeInteger(targetWords) ||
    !Number.isSafeInteger(wordsPerLeaf) ||
    targetWords < 1 ||
    wordsPerLeaf < 1
  )
    return null;
  const leaves = Math.max(1, Math.ceil(targetWords / wordsPerLeaf));
  const groupSize = 6;
  const groups = leaves > groupSize ? Math.ceil(leaves / groupSize) : 0;
  if (leaves + groups > 60) return null;

  const titles = new Set(
    scoreTitles
      .map((title) => title.trim())
      .filter(
        (title) =>
          title.length > 0 && title.length <= 120 && !/[\r\n\t]/.test(title),
      ),
  );
  const chosen = [...titles].slice(0, leaves);
  const topics = [
    "需求理解与实施目标",
    "工作流程与任务分工",
    "人员组织与资源保障",
    "进度安排与节点控制",
    "质量检查与验收标准",
    "异常处理与改进措施",
  ];
  for (let suffix = 0; chosen.length < leaves; suffix++) {
    const topic = topics[suffix % topics.length];
    const title =
      suffix < topics.length
        ? topic
        : "第" + (Math.floor(suffix / topics.length) + 1) + "阶段" + topic;
    if (!titles.has(title)) chosen.push(title);
  }
  function section(
    title: string,
    childTitles: string[] = [],
  ): SuboutlineEditNode {
    const saved = confirmed.find((node) => node.title === title);
    return {
      ...saved,
      title,
      children: childTitles.map(
        (childTitle) =>
          saved?.children.find((child) => child.title === childTitle) ?? {
            title: childTitle,
          },
      ),
    };
  }
  const nodes = groups
    ? Array.from({ length: groups }, (_, index) =>
        section(
          "第" + (index + 1) + "阶段实施安排",
          chosen.slice(index * groupSize, (index + 1) * groupSize),
        ),
      )
    : chosen.map((title) => section(title));
  return { nodes, leaves };
}
