import type { DatabaseSync } from "node:sqlite";
import type {
  AddendumSourceRef,
  SourceConflictModelFinding,
  SourceConflictModelMaterialData,
  SourceConflictModelMaterialReview,
} from "@chengtou/contracts";
import {
  buildMessages,
  checkReply,
  outputSchema,
  promptId,
  type ConflictReplyItem,
} from "../../../../../../packages/prompts/src/source.conflictDetect/v1";
import {
  readConflictModelBasis,
  type ConflictModelBasis,
} from "./conflict-model-basis";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";

const maxRequestBytes = 128 * 1024;
const maxResponseBytes = 256 * 1024;
/** 原文块不多时整份作为候选，否则每个补遗块取最相近的几块。 */
const maxOriginals = 60;
const maxOriginalsPerBlock = 5;

type ReadyBasis = Extract<ConflictModelBasis, { status: "ready" }>;

/** 候选原文改用别名表示：模型只看到别名，真实块号留在本机。 */
export type ConflictModelMaterial = Omit<ReadyBasis, "originals"> & {
  data: SourceConflictModelMaterialData;
  materialJson: string;
  materialBytes: number;
  /** 材料别名与本机出处的对应；模型只看到别名。 */
  addenda: { alias: string; key: string; source: AddendumSourceRef }[];
  originals: { alias: string; source: AddendumSourceRef }[];
};

export type ConflictModelMaterialResult =
  | {
      status: "blocked";
      reason: "sources_required" | "no_addenda" | "nothing_to_review";
    }
  | ConflictModelMaterial;

export type ConflictModelRequest =
  | {
      status: "blocked";
      reason:
        | "sources_required"
        | "no_addenda"
        | "nothing_to_review"
        | "request_limit";
    }
  | ({
      status: "ready";
      requestJson: string;
      messages: ReturnType<typeof buildMessages>;
    } & ConflictModelMaterial);

export type ConflictModelReplyCheck =
  | { status: "ready"; findings: SourceConflictModelFinding[] }
  | {
      status: "invalid_output";
      reason:
        | "schema"
        | "size"
        | "limit"
        | "addendum"
        | "original"
        | "sensitive_output";
    };

function bigrams(text: string): Set<string> {
  const clean = text.replace(/[^\p{L}\p{N}]+/gu, "");
  const grams = new Set<string>();
  for (let index = 0; index + 1 < clean.length; index += 1)
    grams.add(clean.slice(index, index + 2));
  return grams;
}

function similarity(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared += 1;
  return shared / Math.sqrt(left.size * right.size);
}

const sourceKey = (source: AddendumSourceRef) =>
  `${source.fileId}:${source.generation}:${source.ordinal}`;

/**
 * 候选原文按与补遗块的字面重合度选取，只用于缩小送检范围；
 * 模型只能从送检的候选里选出处，程序再按别名还原真实块号。
 */
function selectOriginals(
  basis: Extract<ConflictModelBasis, { status: "ready" }>,
): { text: string; source: AddendumSourceRef }[] {
  if (basis.originals.length <= maxOriginals) return basis.originals;
  const grams = basis.originals.map((original) => bigrams(original.text));
  const best = new Map<string, number>();
  for (const block of basis.reviewBlocks) {
    const blockGrams = bigrams(block.text);
    const ranked = basis.originals
      .map((original, index) => ({
        key: sourceKey(original.source),
        score: similarity(blockGrams, grams[index]),
      }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
      .slice(0, maxOriginalsPerBlock);
    for (const { key, score } of ranked)
      best.set(key, Math.max(best.get(key) ?? 0, score));
  }
  const chosen = new Set(
    [...best.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, maxOriginals)
      .map(([key]) => key),
  );
  return basis.originals.filter((original) =>
    chosen.has(sourceKey(original.source)),
  );
}

/** 依据齐备时生成送检材料；材料与依据同源，读取核对与发送不会各算一份。 */
export function buildConflictModelMaterial(
  basis: ConflictModelBasis,
): ConflictModelMaterialResult {
  if (basis.status !== "ready")
    return { status: "blocked", reason: basis.status };
  const addenda = basis.reviewBlocks.map((block, index) => ({
    alias: `addendum-${index + 1}`,
    key: block.key,
    source: block.source,
  }));
  const originals = selectOriginals(basis)
    .map((original) => ({ source: original.source, text: original.text }))
    .sort(
      (a, b) =>
        a.source.fileId.localeCompare(b.source.fileId) ||
        a.source.ordinal - b.source.ordinal,
    )
    .map((original, index) => ({
      alias: `original-${index + 1}`,
      source: original.source,
      text: original.text,
    }));
  const data: SourceConflictModelMaterialData = {
    version: "source-conflict-material:v1",
    addenda: basis.reviewBlocks.map((block, index) => ({
      id: addenda[index].alias,
      text: block.text,
      knownKind: block.knownKind,
      knownClause: block.knownClause,
    })),
    originals: originals.map(({ alias, text }) => ({ id: alias, text })),
  };
  const materialJson = JSON.stringify(data);
  return {
    ...basis,
    data,
    materialJson,
    materialBytes: Buffer.byteLength(materialJson, "utf8"),
    addenda,
    originals: originals.map(({ alias, source }) => ({ alias, source })),
  };
}

export function prepareConflictModelRequest(
  basis: ConflictModelBasis,
): ConflictModelRequest {
  const material = buildConflictModelMaterial(basis);
  if (material.status === "blocked") return material;
  const messages = buildMessages(material);
  const requestJson = JSON.stringify({ promptId, messages, outputSchema });
  if (Buffer.byteLength(requestJson, "utf8") > maxRequestBytes)
    return { status: "blocked", reason: "request_limit" };
  return { ...material, status: "ready", messages, requestJson };
}

/** 读取拟发送材料供本机核对；出处只留在本机。 */
export function readConflictModelMaterialReview(
  db: DatabaseSync,
): SourceConflictModelMaterialReview {
  const basis = readConflictModelBasis(db);
  if (basis.status !== "ready")
    return { status: "blocked", reason: basis.status };
  const material = buildConflictModelMaterial(basis);
  if (material.status === "blocked") return material;
  return {
    status: "ready",
    data: material.data,
    reviewKey: basis.basisKey,
    materialBytes: material.materialBytes,
    sources: {
      addenda: material.addenda.map(({ alias, source }) => ({
        id: alias,
        source,
      })),
      originals: material.originals.map(({ alias, source }) => ({
        id: alias,
        source,
      })),
    },
  };
}

function toFindings(
  items: ConflictReplyItem[],
  material: ConflictModelMaterial,
): SourceConflictModelFinding[] {
  const addenda = new Map(material.addenda.map((item) => [item.alias, item]));
  const originals = new Map(
    material.originals.map((item) => [item.alias, item]),
  );
  const findings: SourceConflictModelFinding[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const addendum = addenda.get(item.addendumId);
    if (!addendum || seen.has(addendum.key)) continue;
    seen.add(addendum.key);
    const original = item.originalId
      ? originals.get(item.originalId)?.source
      : undefined;
    findings.push({
      key: addendum.key,
      kind: item.kind,
      ...(original ? { original } : {}),
    });
  }
  return findings;
}

/** 模型回复按材料逐条还原：编号必须是送检的别名，出处按别名还原为真实块号。 */
export function checkConflictModelReply(
  responseText: string,
  material: ConflictModelMaterial,
): ConflictModelReplyCheck {
  if (Buffer.byteLength(responseText, "utf8") > maxResponseBytes)
    return { status: "invalid_output", reason: "size" };
  let value: unknown;
  try {
    value = JSON.parse(responseText);
  } catch {
    return { status: "invalid_output", reason: "schema" };
  }
  const checked = checkReply(
    value,
    material.addenda.map(({ alias }) => alias),
    material.originals.map(({ alias }) => alias),
  );
  if (!checked.ok) return { status: "invalid_output", reason: checked.reason };
  // 回复只应含编号和改动类型；出现证件号、联系方式或财务信息一律作废。
  if (containsLabeledSensitiveText(responseText))
    return { status: "invalid_output", reason: "sensitive_output" };
  return {
    status: "ready",
    findings: toFindings(checked.reply.items, material),
  };
}
