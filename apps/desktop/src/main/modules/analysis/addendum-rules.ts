import type {
  AddendumChangeKind,
  AddendumSourceRef,
  ImportedSource,
  SourceBlock,
} from "@chengtou/contracts";

// 候选按当前原文即时计算：补遗块引用了原文条款号，或带改动关键词，才算一条待确认条款。
const CHANGE_KEYWORDS: [AddendumChangeKind, RegExp][] = [
  ["repeal", /废止|取消|作废|删除|不再执行|终止/u],
  ["modify", /修改|调整|变更|更改|改为|更正|修订/u],
  ["add", /补充|新增|增加|另行|增补/u],
];

const CLAUSE_REFERENCE =
  /第\s*([0-9一二三四五六七八九十百零〇]+(?:\s*\.\s*[0-9]+)*)\s*条|([0-9]+(?:\.[0-9]+){1,3})/gu;

export function clauseReferences(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(CLAUSE_REFERENCE))
    found.add((match[1] ?? match[2]).replace(/\s+/gu, ""));
  return [...found];
}

function startsWithClause(text: string, clause: string): boolean {
  const escaped = clause.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(
    `^\\s*(?:第\\s*)?${escaped}\\s*(?:条|[、.．:：)）]|\\s|$)`,
    "u",
  ).test(text);
}

export function changeKind(text: string): AddendumChangeKind | undefined {
  return CHANGE_KEYWORDS.find(([, pattern]) => pattern.test(text))?.[0];
}

export function sourceRef(
  file: ImportedSource,
  ordinal: number,
): AddendumSourceRef {
  return {
    fileId: file.id,
    generation: file.generation,
    ordinal,
    label: `${file.name} · 块 ${ordinal}`,
  };
}

/** 补遗块引用的第一个能在招标原文里定位的条款号及其出处。 */
export function locateOriginal(
  block: SourceBlock,
  originals: ImportedSource[],
): { clause?: string; original?: AddendumSourceRef } {
  for (const clause of clauseReferences(block.text)) {
    for (const file of originals) {
      const found = file.blocks.find((candidate) =>
        startsWithClause(candidate.text, clause),
      );
      if (found) return { clause, original: sourceRef(file, found.ordinal) };
    }
  }
  return {};
}

/** 条款编号「文件:代次:块号」；文件代次或角色变化后旧编号不再适用。 */
export function addendumBlockKey(
  file: ImportedSource,
  block: SourceBlock,
): string {
  return `${file.id}:${file.generation}:${block.ordinal}`;
}

export type AddendumBlockRule =
  | { flagged: false }
  | {
      flagged: true;
      kind: AddendumChangeKind;
      clause?: string;
      original?: AddendumSourceRef;
    };

/** 本地规则对一个补遗块的判定；模型补充识别只处理规则没覆盖到的部分。 */
export function classifyAddendumBlock(
  block: SourceBlock,
  originals: ImportedSource[],
): AddendumBlockRule {
  const { clause, original } = locateOriginal(block, originals);
  const kind = changeKind(block.text);
  // 补遗的章节标题只在引用了原文条款号时才算条款，避免把「一、修改内容」当成改动。
  if (block.kind === "heading" && !clause) return { flagged: false };
  if (!kind && !clause) return { flagged: false };
  return {
    flagged: true,
    kind: kind ?? "modify",
    ...(clause ? { clause } : {}),
    ...(original ? { original } : {}),
  };
}
