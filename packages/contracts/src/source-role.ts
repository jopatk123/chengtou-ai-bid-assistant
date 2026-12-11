/** 源文件在本次投标中的角色（功能需求 FR-IMP-07）。 */
export const SOURCE_ROLES = ["tender", "addendum", "clarification"] as const;

export type SourceRole = (typeof SOURCE_ROLES)[number];
