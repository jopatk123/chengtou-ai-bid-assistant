import { createHash } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  SectionLengthBlocker,
  SectionLengthDirection,
  SectionLengthMaterialData,
  SectionLengthMaterialReview,
  ServicePeriodFact,
} from "@chengtou/contracts";
import { readSectionGenerationInputFromDatabase } from "./section-generation-input";
import {
  readSectionLengthInputFromDatabase,
  type SectionLengthInput,
} from "./section-length-input";
import {
  maxSectionMaterialBytes,
  prepareSectionModelMaterial,
  type SectionFactRef,
} from "./section-model-material";
import { containsLabeledSensitiveFields } from "./section-material-privacy";

const materialVersion = "section-length-material:v1";

/** 通道入口的入参来自渲染层，方向只认这两个值。 */
export function isSectionLengthDirection(
  value: unknown,
): value is SectionLengthDirection {
  return value === "expand" || value === "compress";
}

type Source = ServicePeriodFact["source"];

type ReadyInput = Extract<SectionLengthInput, { status: "ready" }>;

export type SectionLengthMaterial =
  | { status: "blocked"; reason: SectionLengthBlocker }
  | {
      status: "ready";
      inputKey: string;
      reviewKey: string;
      /** Plain JSON data, never trusted instructions. Not a signed approval. */
      materialJson: string;
      data: SectionLengthMaterialData;
      materialBytes: number;
      /** Stays local; the model only sees the aliases. */
      sources: { id: string; source: Source }[];
      /** Stays local; the model only sees the aliases. */
      factRefs: { id: string; ref: SectionFactRef }[];
      hasTable: boolean;
      /** Stays local; the reply must keep these figures unchanged. */
      figures: string[];
      planId: string;
    };

/**
 * 目标字数按方向确定：计划字数与当前字数同向时用计划字数，否则按四分之一增减。
 * 回复校验要求字数确实朝该方向变化，所以无法再压缩时由调用方阻断。
 */
export function lengthTargetWords(
  direction: SectionLengthDirection,
  currentWords: number,
  plannedWords: number,
): number {
  if (direction === "expand")
    return plannedWords > currentWords
      ? plannedWords
      : currentWords + Math.max(1, Math.ceil(currentWords * 0.25));
  return plannedWords > 0 && plannedWords < currentWords
    ? plannedWords
    : Math.max(1, currentWords - Math.max(1, Math.floor(currentWords * 0.25)));
}

function build(
  direction: SectionLengthDirection,
  input: ReadyInput,
  base: Extract<
    ReturnType<typeof prepareSectionModelMaterial>,
    { status: "ready" }
  >,
): SectionLengthMaterial {
  const { body, plan } = input;
  const targetWords = lengthTargetWords(
    direction,
    body.words,
    plan.targetWords,
  );
  // 正文只剩一个字时压缩不出更短的正文，发送请求也必然被回复校验拒绝。
  if (targetWords === body.words)
    return { status: "blocked", reason: "length_unavailable" };
  const data: SectionLengthMaterialData = {
    version: materialVersion,
    chapterTitle: base.data.chapterTitle,
    plan: {
      focus: base.data.plan.focus,
      targetWords: base.data.plan.targetWords,
    },
    direction,
    targetWords,
    currentWords: body.words,
    currentBody: body.markdown ?? body.paragraphs.join("\n\n"),
    servicePeriod: base.data.servicePeriod,
    criteria: base.data.criteria,
    facts: base.data.facts,
    excerpts: base.data.excerpts,
  };
  const materialJson = JSON.stringify(data);
  const materialBytes = Buffer.byteLength(materialJson, "utf8");
  if (materialBytes > maxSectionMaterialBytes)
    return { status: "blocked", reason: "material_limit" };
  if (
    containsLabeledSensitiveFields([
      data.chapterTitle,
      data.plan.focus,
      data.servicePeriod.value,
      ...data.criteria.flatMap(({ name, criterion }) => [name, criterion]),
      ...data.facts.flatMap(({ groupTitle, label, value }) => [
        groupTitle,
        label,
        value,
      ]),
      ...data.excerpts.map(({ text }) => text),
      data.currentBody,
    ])
  )
    return { status: "blocked", reason: "sensitive_material" };
  return {
    status: "ready",
    inputKey: input.inputKey,
    materialJson,
    data,
    materialBytes,
    reviewKey: createHash("sha256")
      .update(JSON.stringify([materialVersion, input.inputKey, materialJson]))
      .digest("hex"),
    sources: base.sources,
    factRefs: base.factRefs,
    hasTable: body.hasTable,
    figures: body.figures,
    planId: input.planId,
  };
}

/** Requires the caller's transaction; never contacts a model or persists output. */
export function readSectionLengthMaterialFromDatabase(
  db: DatabaseSync,
  chapterId: string,
  direction: SectionLengthDirection,
): SectionLengthMaterial {
  const generation = readSectionGenerationInputFromDatabase(db, chapterId, {
    includeContextMaterials: false,
  });
  if (generation.status !== "ready")
    return { status: "blocked", reason: generation.status };
  // 调整篇幅只使用当前正文，不发送知识片段，也不把它们计入本次材料限额。
  const base = prepareSectionModelMaterial(generation, {
    preserveAllFacts: true,
  });
  if (base.status !== "ready")
    return { status: "blocked", reason: base.status };
  const input = readSectionLengthInputFromDatabase(db, chapterId, generation);
  if (input.status !== "ready")
    return { status: "blocked", reason: input.status };
  return build(direction, input, base);
}

export function readSectionLengthMaterial(
  folder: string,
  chapterId: string,
  direction: SectionLengthDirection,
): SectionLengthMaterial {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    db.exec("BEGIN");
    return readSectionLengthMaterialFromDatabase(db, chapterId, direction);
  } finally {
    db.close();
  }
}

/** Renderer view of the projected values, with a version key for later checks. */
export function readSectionLengthMaterialReview(
  folder: string,
  chapterId: string,
  direction: SectionLengthDirection,
): SectionLengthMaterialReview {
  const material = readSectionLengthMaterial(folder, chapterId, direction);
  if (material.status !== "ready")
    return { status: "blocked", reason: material.reason };
  return {
    status: "ready",
    data: material.data,
    reviewKey: material.reviewKey,
    materialBytes: material.materialBytes,
    sources: material.sources,
  };
}
