import type { OutlineNode } from "../../queries/viewModels";

/** 展示编号按树顺序实时计算，不作为权威数据（功能需求 §3.3 稳定 ID）。 */
export function numberedTitles(
  nodes: OutlineNode[],
  prefix = "",
): Map<string, string> {
  const titles = new Map<string, string>();
  nodes.forEach((node, index) => {
    const number = prefix ? `${prefix}.${index + 1}` : `${index + 1}`;
    titles.set(node.id, `${number} ${node.title}`);
    numberedTitles(node.children ?? [], number).forEach((title, id) =>
      titles.set(id, title),
    );
  });
  return titles;
}

export function totalWords(node: OutlineNode): number {
  return (
    node.children?.reduce((sum, child) => sum + totalWords(child), 0) ??
    node.words ??
    0
  );
}

export function countLeaves(nodes: OutlineNode[]): number {
  return nodes.reduce(
    (sum, node) => sum + (node.children ? countLeaves(node.children) : 1),
    0,
  );
}

export function filterTree(
  nodes: OutlineNode[],
  keyword: string,
): OutlineNode[] {
  if (!keyword) return nodes;
  return nodes.flatMap((node) => {
    if (node.title.includes(keyword)) return [node];
    const children = filterTree(node.children ?? [], keyword);
    return children.length ? [{ ...node, children }] : [];
  });
}
