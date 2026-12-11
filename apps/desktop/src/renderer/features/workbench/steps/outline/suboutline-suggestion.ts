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
  for (let suffix = 1; chosen.length < leaves; suffix++) {
    const title = "技术响应 " + suffix;
    if (!titles.has(title)) chosen.push(title);
  }
  function section(
    title: string,
    childTitles: string[] = [],
  ): SuboutlineEditNode {
    const saved = confirmed.find((node) => node.title === title);
    return {
      ...(saved?.id && { id: saved.id }),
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
          "响应分组 " + (index + 1),
          chosen.slice(index * groupSize, (index + 1) * groupSize),
        ),
      )
    : chosen.map((title) => section(title));
  return { nodes, leaves };
}
