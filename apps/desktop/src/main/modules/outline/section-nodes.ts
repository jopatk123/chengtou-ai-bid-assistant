import { randomUUID } from "node:crypto";
import type {
  SuboutlineSnapshot,
  SuboutlineNode,
  SuboutlineEditNode,
} from "@chengtou/contracts";
import { isDocumentCharacter } from "../analysis/document-text";
const maxNodes = 60;
export class InvalidNodes extends Error {}

export function buildNodes(
  raw: unknown,
  saved: SuboutlineSnapshot | null,
): SuboutlineNode[] {
  if (!Array.isArray(raw) || raw.length > maxNodes)
    throw new InvalidNodes("二三级目录最多 60 个节点。");

  const known = new Set(
    saved?.nodes.flatMap((node) => [
      node.id,
      ...node.children.map(({ id }) => id),
    ]),
  );
  const assigned = new Set<string>();
  let count = 0;
  function leaf(value: unknown, titles: Set<string>) {
    if (!value || typeof value !== "object")
      throw new InvalidNodes("目录节点格式无效。");
    const entry = value as Record<string, unknown>;
    if (typeof entry.title !== "string")
      throw new InvalidNodes("请为每个节点填写标题。");
    const title = entry.title.trim();
    if (
      !title ||
      title.length > 120 ||
      /[\r\n\t]/u.test(title) ||
      [...title].some((char) => !isDocumentCharacter(char.codePointAt(0)!))
    )
      throw new InvalidNodes("标题须为一行，长度为 1 至 120 个字符。");
    if (titles.has(title)) throw new InvalidNodes("同一级的标题不能重复。");
    titles.add(title);
    const id = entry.id ?? randomUUID();
    if (
      typeof id !== "string" ||
      (entry.id !== undefined && !known.has(id)) ||
      assigned.has(id)
    )
      throw new InvalidNodes("节点编号已变化或重复，请重新读取。");
    assigned.add(id);
    count++;
    const { focus, scoreIds } = entry;
    if (
      focus !== undefined &&
      (typeof focus !== "string" ||
        focus.length > 200 ||
        /[\r\n\t]/u.test(focus) ||
        [...focus].some((c) => !isDocumentCharacter(c.codePointAt(0)!)))
    )
      throw new InvalidNodes("小节写作要点须在 200 字以内。");
    if (
      scoreIds !== undefined &&
      (!Array.isArray(scoreIds) ||
        scoreIds.length > 200 ||
        scoreIds.some((v) => typeof v !== "string" || !v || v.length > 512))
    )
      throw new InvalidNodes("评分关联无效。");
    return {
      id,
      title,
      ...(focus?.trim() ? { focus: focus.trim() } : {}),
      ...(scoreIds?.length ? { scoreIds: [...new Set<string>(scoreIds)] } : {}),
      children: entry.children,
    };
  }

  const titles = new Set<string>();
  return raw.map((entry) => {
    const { children, ...parent } = leaf(entry, titles);
    if (!Array.isArray(children) || children.length > maxNodes)
      throw new InvalidNodes("三级目录格式无效。");
    const childTitles = new Set<string>();
    const leaves = children.map((child) => {
      const result = leaf(child, childTitles);
      if (result.children !== undefined)
        throw new InvalidNodes("目录最多支持三级。");
      const { children: ignored, ...leafNode } = result;
      void ignored;
      return leafNode;
    });
    if (count > maxNodes) throw new InvalidNodes("二三级目录最多 60 个节点。");
    return { ...parent, children: leaves };
  });
}

export function plannedSections(
  raw: unknown,
  saved: SuboutlineSnapshot | null = null,
): SuboutlineEditNode[] {
  const known = new Set(
    saved?.nodes.flatMap((n) => [n.id, ...n.children.map((c) => c.id)]),
  );
  return buildNodes(raw, saved).map(({ id, children, ...parent }) => {
    return {
      ...(known.has(id) ? { id } : {}),
      ...parent,
      children: children.map(({ id, ...leaf }) => {
        return known.has(id) ? { id, ...leaf } : leaf;
      }),
    };
  });
}
