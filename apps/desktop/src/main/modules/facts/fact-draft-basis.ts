import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  DeliveryField,
  FactMissingStrategy,
  InfoField,
  SourcedPassage,
  TechnicalAnalysisKey,
  TechnicalScores,
} from "@chengtou/contracts";
import { promptId } from "../../../../../../packages/prompts/src/facts.draft/v1";
import { readAnalysisFromDatabase } from "../../analysis-results";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import { readFactSheetFromDatabase } from "./fact-sheet";

/** 起草材料只取白名单内的非敏感内容；甲方联系方式和预算金额不进入材料。 */
const projectLabels = new Set(["项目名称", "项目编号", "采购方式"]);

export type FactDraftSource = {
  strategy: FactMissingStrategy;
  project: { label: string; value: string }[];
  servicePeriod: { label: string; value: string }[];
  scores: { name: string; criterion: string }[];
  scoreRules: string[];
  responseRequirements: string[];
  projectOverview: string[];
  outline: { number: string; title: string; depth: number }[];
};

export type FactDraftBasis =
  | { status: "outline_required" | "stale" }
  | {
      status: "ready";
      /** 覆盖目录、解析、缺值方式和提示词版本；候选只在指纹一致时有效。 */
      basisKey: string;
      /** 发送给模型的材料原文；指纹即由它派生，读取与发送不会各算一份。 */
      materialJson: string;
      excludedSensitive: number;
      strategy: FactMissingStrategy;
      /** 起草所依据的解析项及其版本；采用候选时记为事实项的上游。 */
      analysis: { key: TechnicalAnalysisKey; version: number }[];
    };

/**
 * 逐条剔除标注了证件号、联系方式或财务值的文本，并记下被排除的条数；
 * 被排除的条款不进入材料，也不影响其余条款起草。
 */
export function buildFactDraftMaterial(source: FactDraftSource) {
  let excludedSensitive = 0;
  const allowed = (text: string) => {
    if (!text.trim()) return false;
    if (!containsLabeledSensitiveText(text)) return true;
    excludedSensitive += 1;
    return false;
  };
  const texts = (values: readonly string[]) => values.filter(allowed);
  const fields = (values: readonly { label: string; value: string }[]) =>
    values
      .filter(({ label, value }) => allowed(`${label}：${value}`))
      .map(({ label, value }) => ({ label, value }));
  const materialJson = JSON.stringify({
    strategy: source.strategy,
    project: fields(source.project),
    servicePeriod: fields(source.servicePeriod),
    scores: source.scores
      .filter(({ name, criterion }) => allowed(`${name}：${criterion}`))
      .map(({ name, criterion }) => ({ name, criterion })),
    scoreRules: texts(source.scoreRules),
    responseRequirements: texts(source.responseRequirements),
    projectOverview: texts(source.projectOverview),
    outline: source.outline
      .filter(({ title }) => allowed(title))
      .map(({ number, title, depth }) => ({ number, title, depth })),
  });
  return { materialJson, excludedSensitive };
}

function current<T>(
  db: DatabaseSync,
  key: TechnicalAnalysisKey,
  scopeVersion: number,
) {
  const state = readAnalysisFromDatabase<T>(db, key);
  const { result } = state;
  if (
    !result ||
    result.error ||
    result.scopeVersion !== scopeVersion ||
    state.lockedVersion !== scopeVersion
  )
    return undefined;
  return {
    key,
    version: result.version,
    payload: result.payload ?? null,
    analysisRevision: state.analysisRevision,
  };
}

/** 事实起草依据：已确认目录、当前解析结果和项目缺值方式。 */
export function readFactDraftBasis(db: DatabaseSync): FactDraftBasis {
  const outline = readOutlineSelectionFromDatabase(db);
  const confirmation = outline.confirmation;
  if (!confirmation) return { status: "outline_required" };
  const nodes = readWritingOutlineFromDatabase(db, outline);
  if (outline.needsReview || nodes.some(({ needsReview }) => needsReview))
    return { status: "stale" };
  const { snapshot } = confirmation;

  const info = current<InfoField[]>(db, "projectInfo", snapshot.scopeVersion);
  const delivery = current<DeliveryField[]>(
    db,
    "deliveryAndServiceRequirements",
    snapshot.scopeVersion,
  );
  const scores = current<TechnicalScores>(
    db,
    "techRequirements",
    snapshot.scopeVersion,
  );
  const response = current<SourcedPassage[]>(
    db,
    "responseFileRequirements",
    snapshot.scopeVersion,
  );
  const overview = current<SourcedPassage[]>(
    db,
    "projectOverview",
    snapshot.scopeVersion,
  );
  if (
    !info ||
    !delivery ||
    !scores ||
    !response ||
    !overview ||
    scores.analysisRevision !== snapshot.analysisRevision
  )
    return { status: "stale" };

  const strategy = readFactSheetFromDatabase(db).defaultStrategy;
  const { materialJson, excludedSensitive } = buildFactDraftMaterial({
    strategy,
    project: (info.payload ?? [])
      .filter(({ label }) => projectLabels.has(label))
      .map(({ label, value }) => ({ label, value })),
    servicePeriod: (delivery.payload ?? []).map(({ label, value }) => ({
      label,
      value,
    })),
    scores: (scores.payload?.items ?? []).map(({ name, criterion }) => ({
      name,
      criterion,
    })),
    scoreRules: (scores.payload?.rules ?? []).map(({ text }) => text),
    responseRequirements: (response.payload ?? []).map(({ text }) => text),
    projectOverview: (overview.payload ?? []).map(({ text }) => text),
    outline: nodes.map(({ number, title, depth }) => ({
      number,
      title,
      depth,
    })),
  });
  return {
    status: "ready",
    basisKey: createHash("sha256")
      .update(JSON.stringify(["facts-draft:v1", promptId, materialJson]))
      .digest("hex"),
    materialJson,
    excludedSensitive,
    strategy,
    analysis: [info, delivery, scores, response, overview].map(
      ({ key, version }) => ({ key, version }),
    ),
  };
}
