import type { DatabaseSync } from "node:sqlite";
import type {
  SectionDraftCandidate,
  WritingOutlineNode,
} from "@chengtou/contracts";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import {
  dependenciesAreCurrent,
  readDependencies,
} from "../dependencies/dependency";
import { libraryPath } from "../library/library-location";
import { withKnowledgeVersions } from "../library/knowledge-versions";
import { readSectionBasisKey } from "./section-basis-key";

/** 单条相邻提要最多带多少字的正文首段：够模型衔接，不至于挤占本节的原文额度。 */
export const maxNeighborExcerptChars = 200;

/**
 * 相邻章节提要：同一章内按目录顺序紧邻的前一节和后一节。
 * 只带编号、标题和已采用正文的首段，页眉页脚式的内容不参与。
 */
export type SectionNeighborDigest = {
  position: "previous" | "next";
  number: string;
  title: string;
  /** 已采用正文的首段；未采用、待复核或含敏感标注时不出现。 */
  excerpt?: string;
  truncated?: boolean;
};

type NeighborOptions = {
  tree: WritingOutlineNode[];
  outlineConfirmationId: string;
  periodConfirmationId: string;
};

/** 只在本地读取，用于避免相邻章节写重复内容；不发送章节编号之外的定位信息。 */
export function readSectionNeighborDigests(
  db: DatabaseSync,
  chapterId: string,
  { tree, outlineConfirmationId, periodConfirmationId }: NeighborOptions,
): SectionNeighborDigest[] {
  const leaves = tree.filter(({ isLeaf }) => isLeaf);
  const index = leaves.findIndex(({ id }) => id === chapterId);
  if (index < 0) return [];
  const current = leaves[index];
  const digests: SectionNeighborDigest[] = [];
  for (const [offset, position] of [
    [-1, "previous"],
    [1, "next"],
  ] as const) {
    const neighbor = leaves[index + offset];
    // 跨章的邻居不取：读起来不相邻，塞进材料只会把无关内容带进来。
    if (!neighbor || neighbor.rootId !== current.rootId) continue;
    if (neighbor.needsReview) continue;
    if (containsLabeledSensitiveText(neighbor.title)) continue;
    const digest: SectionNeighborDigest = {
      position,
      number: neighbor.number,
      title: neighbor.title,
    };
    const excerpt = readAdoptedExcerpt(db, neighbor, {
      outlineConfirmationId,
      periodConfirmationId,
    });
    if (excerpt) Object.assign(digest, excerpt);
    digests.push(digest);
  }
  return digests;
}

/** 取该节已采用正文的首段；依据或依赖已变时不给正文，只留标题。 */
function readAdoptedExcerpt(
  db: DatabaseSync,
  neighbor: WritingOutlineNode,
  {
    outlineConfirmationId,
    periodConfirmationId,
  }: Omit<NeighborOptions, "tree">,
): { excerpt: string; truncated?: true } | null {
  const row = db
    .prepare(
      `SELECT a.id, c.basis_key, c.outline_confirmation_id,
              c.fact_confirmation_id, c.content_json
       FROM section_adoption a
       JOIN section_candidate c ON c.id=a.candidate_id
       WHERE c.chapter_id=? ORDER BY a.sequence DESC LIMIT 1`,
    )
    .get(neighbor.id);
  if (!row) return null;
  const basisKey = readSectionBasisKey({
    outlineConfirmationId,
    periodConfirmationId,
    chapterId: neighbor.id,
    ...(neighbor.nodeKey ? { nodeKey: neighbor.nodeKey } : {}),
  });
  // 依据变了就说明这段正文写的是旧口径，宁可不给也不能让下一节照着抄。
  if (
    String(row.outline_confirmation_id) !== outlineConfirmationId ||
    String(row.fact_confirmation_id) !== periodConfirmationId
  )
    return null;
  let candidate: SectionDraftCandidate;
  try {
    candidate = JSON.parse(String(row.content_json)) as SectionDraftCandidate;
  } catch {
    return null;
  }
  // 本地正文按配方指纹核对；模型正文的依据记的是单次运行的标识，
  // 只能按目录与服务期限确认、标题快照和依赖版本核对（重算其材料指纹要递归取材）。
  if (candidate.origin === "local_service_period") {
    if (String(row.basis_key) !== basisKey) return null;
  } else if (
    candidate.chapterTitle !== neighbor.title ||
    !adoptionDependenciesAreCurrent(db, String(row.id))
  )
    return null;
  // 人工改过的正文以最近一次编辑为准；手艺改稿同样要过依据核对。
  const edit = db
    .prepare(
      "SELECT paragraphs_json FROM section_body_edit WHERE adoption_id=? ORDER BY sequence DESC LIMIT 1",
    )
    .get(String(row.id));
  let paragraphs: string[] = candidate.paragraphs;
  if (edit) {
    try {
      paragraphs = JSON.parse(String(edit.paragraphs_json)) as string[];
    } catch {
      return null;
    }
  }
  const text = paragraphs.map((item) => item.trim()).find(Boolean);
  if (!text || containsLabeledSensitiveText(text)) return null;
  const chars = Array.from(text);
  return chars.length > maxNeighborExcerptChars
    ? {
        excerpt: chars.slice(0, maxNeighborExcerptChars).join(""),
        truncated: true,
      }
    : { excerpt: text };
}

/** 模型正文的依赖（事实、知识）变了就视为待复核，不把旧内容传给相邻章节。 */
function adoptionDependenciesAreCurrent(
  db: DatabaseSync,
  adoptionId: string,
): boolean {
  const deps = readDependencies(db, {
    type: "section_adoption",
    id: adoptionId,
  });
  if (!deps.some(({ type }) => type === "knowledge"))
    return dependenciesAreCurrent(db, deps);
  return withKnowledgeVersions(libraryPath(), (knowledgeVersion) =>
    dependenciesAreCurrent(db, deps, { knowledgeVersion }),
  );
}
