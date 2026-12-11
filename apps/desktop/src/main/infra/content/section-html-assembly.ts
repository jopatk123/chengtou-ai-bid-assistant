import { validateSectionHtml } from "./section-html";

export type SectionHtmlPart = { id: string; title: string; html: string };

/**
 * 组装多节正文时核对区块 ID 跨节不重复（功能需求 §5.7.1）；单节校验只保证节内唯一。
 * 任一节未通过校验或 ID 重复时拒绝整份组装，并指出冲突的两个小节。
 */
export function assertUniqueBlockIds(parts: readonly SectionHtmlPart[]): void {
  const owners = new Map<string, string>();
  for (const part of parts) {
    const checked = validateSectionHtml(part.html);
    if (!checked.ok)
      throw new Error(
        `「${part.title}」的正文未通过校验：${checked.issue.message}`,
      );
    for (const { id } of checked.blocks) {
      const owner = owners.get(id);
      if (owner)
        throw new Error(
          `区块 id「${id}」在「${owner}」和「${part.title}」中重复，无法组装。`,
        );
      owners.set(id, part.title);
    }
  }
}
