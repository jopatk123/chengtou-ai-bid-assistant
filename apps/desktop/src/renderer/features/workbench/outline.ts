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

export function totalTargetWords(node: OutlineNode): number {
  return (
    node.children?.reduce((sum, child) => sum + totalTargetWords(child), 0) ??
    node.targetWords ??
    0
  );
}

export type FlatNode = {
  node: OutlineNode;
  number: string;
  depth: number;
  /** 所属一级章节是否拟导出。 */
  included: boolean;
};

/** 按展示顺序展开目录树，`collapsed` 中的节点不展开子节点。 */
export function flattenTree(
  nodes: OutlineNode[],
  collapsed: ReadonlySet<string> = new Set(),
): FlatNode[] {
  const rows: FlatNode[] = [];
  const walk = (
    list: OutlineNode[],
    prefix: string,
    depth: number,
    included: boolean,
  ) => {
    list.forEach((node, index) => {
      const number = prefix ? `${prefix}.${index + 1}` : `${index + 1}`;
      const own = depth === 0 ? node.included !== false : included;
      rows.push({ node, number, depth, included: own });
      if (node.children && !collapsed.has(node.id)) {
        walk(node.children, number, depth + 1, own);
      }
    });
  };
  walk(nodes, "", 0, true);
  return rows;
}

export function findNode(
  nodes: OutlineNode[],
  id: string | undefined,
): OutlineNode | undefined {
  if (!id) return undefined;
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findNode(node.children ?? [], id);
    if (found) return found;
  }
  return undefined;
}
