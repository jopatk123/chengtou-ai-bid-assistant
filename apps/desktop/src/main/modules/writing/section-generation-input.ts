import { formIdentifiers, tenderBlocks } from "../business/tender-forms";
import { readSectionGenerationBasis } from "./section-generation-basis";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  KnowledgeSkipReason,
  OutlineSelectionState,
  SectionFactEvidence,
  SectionGenerationBlocker,
  SectionPlanInput,
  SectionWritingContext,
  WritingOutlineNode,
} from "@chengtou/contracts";
import { planReferences } from "./plan-knowledge";
import { readQuotableFacts } from "../facts/quotable-facts";
import {
  readKnowledgePassages,
  type KnowledgePassage,
} from "../library/knowledge-material";
import { libraryPath } from "../library/library-location";
import {
  readSectionNeighborDigests,
  type SectionNeighborDigest,
} from "./section-neighbor-digests";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import { type SectionSourceExcerpt } from "./section-source-excerpts";

type Evidence = Extract<SectionWritingContext, { status: "ready" }>;

export type SectionGenerationInput =
  | { status: SectionGenerationBlocker }
  | {
      status: "ready";
      inputKey: string;
      evidence: Evidence;
      excerpts: SectionSourceExcerpt[];
      responseColumns?: string[];
      identifiers?: string[];
      /**
       * 本节可引用的事实。事实不进 `inputKey`：改事实只让引用它的章节待复核，
       * 不让全部计划和候选失效。
       */
      facts: SectionFactEvidence[];
      /**
       * 本节计划引用的知识分块，来自资料库当前版。知识不进 `inputKey`：
       * 文档改版按计划快照和正文依赖分别核对，不影响无关章节。
       */
      knowledge: KnowledgePassage[];
      /** 计划引用了但没进材料的文档：已删除、索引未完成或超出预算。 */
      knowledgeSkipped: { documentId: string; reason: KnowledgeSkipReason }[];
      /**
       * 同一章内紧邻的前后两节提要。相邻节的正文随时会被改写，
       * 不进 `inputKey`，否则每写一节都会让其它节的候选失效。
       */
      neighbors: SectionNeighborDigest[];
      plan: { id: string; fields: SectionPlanInput };
    };

/** Requires the caller's transaction so the evidence and saved plan share one snapshot. */
export function readSectionGenerationInputFromDatabase(
  db: DatabaseSync,
  chapterId: string,
  {
    outline,
    tree,
    includeContextMaterials = true,
  }: {
    outline?: OutlineSelectionState;
    tree?: WritingOutlineNode[];
    /** 核对已有候选、正文或调整篇幅时，跳过知识检索与相邻节取材。 */
    includeContextMaterials?: boolean;
  } = {},
): SectionGenerationInput {
  const basis = readSectionGenerationBasis(db, chapterId, outline, tree);
  if (basis.status !== "ready") return basis;
  const { evidence, inputKey, saved, excerpts } = basis;
  const form =
    basis.responseColumns?.length === 5
      ? formIdentifiers(db, tenderBlocks(db))
      : undefined;
  const includeProse = includeContextMaterials && !basis.responseColumns;
  const neighbors = includeProse
    ? readSectionNeighborDigests(
        db,
        chapterId,
        tree ?? readWritingOutlineFromDatabase(db, outline),
        outline,
      )
    : [];
  const knowledge = includeProse
    ? readKnowledgePassages(
        libraryPath(),
        planReferences(db, saved.plan.knowledgeIds, saved.knowledgeVersions),
        [evidence.chapter.title, ...evidence.scores.map(({ name }) => name)],
      )
    : { passages: [], skipped: [] };
  return {
    status: "ready",
    inputKey,
    evidence,
    excerpts,
    ...(basis.responseColumns && { responseColumns: basis.responseColumns }),
    ...(form && { identifiers: [form.lot, form.item] }),
    facts: readQuotableFacts(db, !!basis.responseColumns),
    knowledge: knowledge.passages,
    knowledgeSkipped: knowledge.skipped,
    neighbors,
    plan: { id: saved.id, fields: saved.plan },
  };
}

/** Local, read-only assembly. Does not contact a model or persist any output. */
export function readSectionGenerationInput(
  folder: string,
  chapterId: string,
): SectionGenerationInput {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readSectionGenerationInputFromDatabase(db, chapterId);
  } finally {
    db.close();
  }
}
