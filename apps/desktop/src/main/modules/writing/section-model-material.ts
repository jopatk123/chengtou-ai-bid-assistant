import { selectSectionFacts } from "./section-fact-selection";
import { createHash } from "node:crypto";
import type {
  SectionModelMaterialData,
  SectionModelMaterialReview,
} from "@chengtou/contracts";
import {
  readSectionGenerationInput,
  type SectionGenerationInput,
} from "./section-generation-input";
import { containsLabeledSensitiveValue } from "./section-material-privacy";
import type { SectionSourceExcerpt } from "./section-source-excerpts";

const materialVersion = "section-model-material:v5";
/** 单节写作与字数调整共用的材料上限。 */
export const maxSectionMaterialBytes = 64 * 1024;

/** 模型回复里的事实编号对应的本地事实条目及当时的版本；只留在本地。 */
export type SectionFactRef = { factId: string; version: number };

/** 模型回复里的知识编号对应的本地文档及当时的版本；只留在本地。 */
export type SectionKnowledgeRef = { documentId: string; version: number };

type ReadyInput = Extract<SectionGenerationInput, { status: "ready" }>;
type Source = SectionSourceExcerpt["source"];
type Unavailable =
  | Exclude<SectionGenerationInput, ReadyInput>
  | { status: "material_limit" | "sensitive_material" };

export type SectionModelMaterial =
  | Unavailable
  | {
      status: "ready";
      inputKey: string;
      reviewKey: string;
      /** Plain JSON data, never trusted instructions. Not a signed approval. */
      materialJson: string;
      data: SectionModelMaterialData;
      materialBytes: number;
      /** Stays local; never serialize the entire review object to a provider. */
      sources: { id: string; source: Source }[];
      /** Stays local; the model only sees the aliases. */
      factRefs: { id: string; ref: SectionFactRef }[];
      /** Stays local; the model only sees the aliases. */
      knowledgeRefs: { id: string; ref: SectionKnowledgeRef }[];
    };

function sourceKey(kind: SectionSourceExcerpt["kind"], source: Source) {
  return JSON.stringify([
    kind,
    source.fileId,
    source.generation,
    source.ordinal,
    source.row ?? null,
  ]);
}

export function prepareSectionModelMaterial(
  input: SectionGenerationInput,
  { preserveAllFacts = false } = {},
): SectionModelMaterial {
  if (input.status !== "ready") return input;
  const { excerpts, evidence, plan, inputKey } = input;
  const aliases = new Map<string, string>();
  const sources: { id: string; source: Source }[] = [];
  const dataExcerpts = excerpts.map(({ kind, source, text, truncated }, i) => {
    const id = "source-" + (i + 1);
    aliases.set(sourceKey(kind, source), id);
    sources.push({ id, source });
    return { id, kind, text, truncated };
  });
  // Only send excerpts that correspond to this section's confirmed fields.
  if (aliases.size !== excerpts.length)
    return { status: "source_excerpt_unavailable" };
  const { servicePeriod, scores } = evidence;
  const periodId = aliases.get(
    sourceKey("service_period", servicePeriod.source),
  );
  if (!periodId) return { status: "source_excerpt_unavailable" };
  const used = new Set([periodId]);
  const criteria = [];
  for (const { name, points, criterion, source } of scores) {
    const sourceId = aliases.get(sourceKey("technical_criterion", source));
    if (!sourceId || !Number.isFinite(points))
      return { status: "source_excerpt_unavailable" };
    used.add(sourceId);
    criteria.push({ name, points, criterion, sourceId });
  }
  if (input.responseColumns) {
    for (const excerpt of dataExcerpts)
      if (excerpt.kind === "technical_requirement") used.add(excerpt.id);
  }
  if (used.size !== excerpts.length)
    return { status: "source_excerpt_unavailable" };

  const facts =
    preserveAllFacts || input.responseColumns
      ? input.facts
      : selectSectionFacts(
          input.facts,
          [
            evidence.chapter.title,
            plan.fields.focus,
            ...scores.flatMap((score) => [score.name, score.criterion]),
          ].join("\n"),
        );
  const factRefs = facts.map(({ id, version }, i) => ({
    id: "fact-" + (i + 1),
    ref: { factId: id, version },
  }));
  const knowledgeRefs = input.knowledge.map(
    ({ documentId, documentVersion }, i) => ({
      id: "knowledge-" + (i + 1),
      ref: { documentId, version: documentVersion },
    }),
  );

  // Explicit allowlist: don't serialize general analysis, project metadata,
  // business records or private locators.
  const data: SectionModelMaterialData = {
    version: materialVersion,
    chapterTitle: evidence.chapter.title,
    plan: {
      focus: plan.fields.focus,
      targetWords: plan.fields.targetWords,
      wantsTable: plan.fields.wantsTable,
      wantsImage: !input.responseColumns && plan.fields.wantsImage,
      figureMethods: input.responseColumns ? [] : plan.fields.figureMethods,
      figureQuota: input.responseColumns ? 0 : plan.fields.figureQuota,
    },
    servicePeriod: { value: servicePeriod.value, sourceId: periodId },
    criteria,
    facts: facts.map(({ groupTitle, label, value }, i) => ({
      id: factRefs[i].id,
      groupTitle,
      label,
      value,
    })),
    ...(input.neighbors.length > 0 && {
      neighbors: input.neighbors.map(
        ({ position, number, title, excerpt, truncated }) => ({
          position,
          number,
          title,
          ...(excerpt ? { excerpt } : {}),
          ...(truncated ? { truncated } : {}),
        }),
      ),
    }),
    excerpts: dataExcerpts,
    ...(input.identifiers && { identifiers: input.identifiers }),
    ...(input.responseColumns && { responseColumns: input.responseColumns }),
    ...(knowledgeRefs.length > 0 && {
      knowledge: input.knowledge.map(({ documentTitle, heading, text }, i) => ({
        id: knowledgeRefs[i].id,
        documentTitle,
        ...(heading ? { heading } : {}),
        text,
      })),
    }),
  };
  const materialJson = JSON.stringify(data);
  const materialBytes = Buffer.byteLength(materialJson, "utf8");
  if (materialBytes > maxSectionMaterialBytes)
    return { status: "material_limit" };
  if (containsLabeledSensitiveValue(data))
    return { status: "sensitive_material" };

  return {
    status: "ready",
    inputKey,
    materialJson,
    data,
    materialBytes,
    reviewKey: createHash("sha256")
      .update(JSON.stringify([materialVersion, inputKey, materialJson]))
      .digest("hex"),
    sources,
    factRefs,
    knowledgeRefs,
  };
}

/** Local review preparation only. Does not grant consent, modify state or send anything. */
export function readSectionModelMaterial(
  folder: string,
  chapterId: string,
): SectionModelMaterial {
  return prepareSectionModelMaterial(
    readSectionGenerationInput(folder, chapterId),
  );
}

/** Renderer view of the projected values, with a version key for later checks. */
export function readSectionModelMaterialReview(
  folder: string,
  chapterId: string,
): SectionModelMaterialReview {
  const input = readSectionGenerationInput(folder, chapterId);
  if (input.status !== "ready")
    return { status: "blocked", reason: input.status };
  const material = prepareSectionModelMaterial(input);
  if (material.status !== "ready")
    return { status: "blocked", reason: material.status };
  return {
    status: "ready",
    data: material.data,
    reviewKey: material.reviewKey,
    materialBytes: material.materialBytes,
    sources: material.sources,
    ...(input.knowledge.length && {
      knowledgeSources: input.knowledge.map(
        ({ documentId, documentVersion, location }, i) => ({
          id: material.knowledgeRefs[i].id,
          documentId,
          version: documentVersion,
          location,
        }),
      ),
    }),
    ...(input.knowledgeSkipped.length && {
      knowledgeSkipped: input.knowledgeSkipped,
    }),
  };
}
