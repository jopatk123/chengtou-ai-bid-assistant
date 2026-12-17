import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type {
  DeliveryField,
  FactDraftState,
  FactMissingStrategy,
  InfoField,
  SourcedPassage,
  TechnicalAnalysisKey,
  TechnicalScores,
} from "@chengtou/contracts";
import { promptId } from "../../../../../../packages/prompts/src/facts.draft/v2";
import { readAnalysisFromDatabase } from "../../analysis-results";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { hasTable } from "../../infra/db/table-columns";
import { libraryPath } from "../library/library-location";
import {
  readKnowledgePassages,
  type KnowledgePassage,
} from "../library/knowledge-material";
import { planReferences } from "../writing/plan-knowledge";
import { readOutlineSelectionFromDatabase } from "../../outline-confirmation";
import { readWritingOutlineFromDatabase } from "../outline/writing-outline";
import {
  readFactDraftLibrary,
  type FactDraftLibrary,
} from "./fact-draft-library";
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
  /** 资信库摘要：只有公司名、资质名称和业绩概要，见 `fact-draft-library.ts`。 */
  library: FactDraftLibrary;
  /** 项目已引用的知识分块；文档改版或删除后不再进入材料。 */
  knowledge: KnowledgePassage[];
};

export type FactDraftEvidence = {
  library: FactDraftLibrary;
  knowledge: KnowledgePassage[];
  tender: string[];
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
      /** 材料里实际带上的资信库摘要条数，供界面在发送前说明。 */
      librarySummary: FactDraftState["librarySummary"];
      /** 与外发材料逐项对应，只在本机保留文档来源及版本。 */
      evidence: FactDraftEvidence;
      strategy: FactMissingStrategy;
      /** 起草所依据的解析项及其版本；采用候选时记为事实项的上游。 */
      analysis: {
        key: TechnicalAnalysisKey;
        version: number;
        passages?: string[];
      }[];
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
  // 资信库摘要先按敏感标注过滤，再把同一份对象写进材料并回传计数。
  const library: FactDraftLibrary = {
    company:
      source.library.company && allowed(source.library.company.name)
        ? { name: source.library.company.name }
        : null,
    certificates: source.library.certificates
      .filter(({ name, category }) => allowed([name, category].join("\n")))
      .map(({ name, category }) => ({ name, category })),
    performances: source.library.performances
      .filter(({ projectName, completedAt }) =>
        allowed([projectName, completedAt].join("\n")),
      )
      .map(({ projectName, completedAt }) => ({ projectName, completedAt })),
  };
  const knowledge = source.knowledge.filter(
    ({ documentTitle, heading, text }) =>
      allowed([documentTitle, heading, text].join("\n")),
  );
  const material = {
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
    library,
    knowledge: knowledge.map(({ documentTitle, heading, text }, index) => ({
      id: "knowledge-" + (index + 1),
      documentTitle,
      ...(heading ? { heading } : {}),
      text,
    })),
  };
  const passages: Partial<Record<TechnicalAnalysisKey, string[]>> = {
    projectInfo: material.project.map((field) => field.value),
    deliveryAndServiceRequirements: material.servicePeriod.map(
      (field) => field.value,
    ),
    techRequirements: [
      ...material.scores.flatMap((score) => [score.name, score.criterion]),
      ...material.scoreRules,
    ],
    responseFileRequirements: material.responseRequirements,
    projectOverview: material.projectOverview,
  };
  const tender = Object.values(passages).flat();
  return {
    passages,
    materialJson: JSON.stringify(material),
    excludedSensitive,
    evidence: { library, knowledge, tender },
  };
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

/** 项目已引用的知识文档；按引用时间倒序，材料顺序随引用更新。 */
function knowledgeIds(db: DatabaseSync): string[] {
  if (!hasTable(db, "knowledge_reference")) return [];
  return db
    .prepare(
      "SELECT document_id FROM knowledge_reference ORDER BY referenced_at DESC, document_id",
    )
    .all()
    .map((row) => String(row.document_id));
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
  const projectName = (info.payload ?? []).find(
    ({ label }) => label === "项目名称",
  )?.value;
  const queries = [
    ...(projectName ? [projectName] : []),
    ...nodes.filter(({ depth }) => depth <= 2).map(({ title }) => title),
  ];
  const { materialJson, excludedSensitive, evidence, passages } =
    buildFactDraftMaterial({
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
      library: readFactDraftLibrary(libraryPath()),
      knowledge: readKnowledgePassages(
        libraryPath(),
        planReferences(db, knowledgeIds(db)),
        queries,
      ).passages,
    });
  const { library, knowledge } = evidence;
  const references = knowledge.map(
    ({ documentId, documentVersion, location }) => [
      documentId,
      documentVersion,
      location,
    ],
  );
  return {
    status: "ready",
    evidence,
    basisKey: createHash("sha256")
      .update(
        JSON.stringify(["facts-draft:v4", promptId, materialJson, references]),
      )
      .digest("hex"),
    materialJson,
    excludedSensitive,
    librarySummary: {
      company: library.company !== null,
      certificates: library.certificates.length,
      performances: library.performances.length,
    },
    strategy,
    analysis: [info, delivery, scores, response, overview].map(
      ({ key, version }) => ({ key, version, passages: passages[key] }),
    ),
  };
}
