import type {
  FactDraftCandidate,
  FactDraftCandidateGroup,
  FactMissingStrategy,
} from "@chengtou/contracts";
import {
  buildMessages,
  checkReply,
  outputSchema,
  promptId,
  type FactDraftReply,
  type FactDraftReplyItem,
} from "../../../../../../packages/prompts/src/facts.draft/v2";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import type { FactDraftBasis, FactDraftEvidence } from "./fact-draft-basis";

const maxRequestBytes = 128 * 1024;
const maxResponseBytes = 256 * 1024;

/** 人员身份、资质证书、业绩和报价不补全（FR-FCT 关键规则 2）。 */
const blockedCategories = new Set([
  "person",
  "qualification",
  "performance",
  "price",
]);

export type FactDraftRequest =
  | {
      status: "blocked";
      reason: "outline_required" | "stale" | "request_limit";
    }
  | ({
      status: "ready";
      requestJson: string;
      messages: ReturnType<typeof buildMessages>;
    } & Extract<FactDraftBasis, { status: "ready" }>);

export type FactDraftReplyCheck =
  | { status: "ready"; groups: FactDraftCandidateGroup[] }
  | {
      status: "invalid_output";
      reason: "schema" | "size" | "limit" | "sensitive_output";
    };

export function prepareFactDraftRequest(
  basis: FactDraftBasis,
): FactDraftRequest {
  if (basis.status !== "ready")
    return { status: "blocked", reason: basis.status };
  const messages = buildMessages(basis);
  const requestJson = JSON.stringify({ promptId, messages, outputSchema });
  if (Buffer.byteLength(requestJson, "utf8") > maxRequestBytes)
    return { status: "blocked", reason: "request_limit" };
  return { ...basis, status: "ready", messages, requestJson };
}

/** 资信字段只能照录。企业资质和业绩不能由招标要求或其他项目的知识片段证明。 */
function credentialSource(
  item: FactDraftReplyItem,
  { library }: FactDraftEvidence,
) {
  switch (item.category) {
    case "company":
      return item.value === library.company?.name && "企业名称";
    case "qualification":
      return (
        library.certificates.some(
          ({ name, category }) =>
            item.value === name || item.value === category,
        ) && "资质证书"
      );
    case "performance":
      return (
        library.performances.some(
          ({ projectName, completedAt }) =>
            item.value === projectName || item.value === completedAt,
        ) && "项目业绩"
      );
    default:
      return false;
  }
}

function candidate(
  groupTitle: string,
  item: FactDraftReplyItem,
  strategy: FactMissingStrategy,
  evidence: FactDraftEvidence,
): FactDraftCandidate {
  const { sourceKind, category, hardRequirement, value } = item;
  const result: FactDraftCandidate = { groupTitle, ...item, strategy };
  if (
    sourceKind === "ai" &&
    (blockedCategories.has(category) || hardRequirement)
  )
    return {
      ...result,
      value: null,
      blockedReason: "人员、资质、业绩、报价和招标硬性要求的承诺不补全。",
    };
  if (value === null) return result;
  const blocked = (reason: string) => ({
    ...result,
    value: null,
    blockedReason: reason,
    sourceNote: reason,
  });
  if (category === "person" || category === "price")
    return blocked("人员和报价须由用户核对后填写。");
  if (sourceKind === "credential") {
    const field = credentialSource(item, evidence);
    if (!field) return blocked("资信摘要没有对应取值，请核对资信库。");
    return { ...result, sourceNote: "资信库 · " + field };
  }
  if (category === "qualification" || category === "performance")
    return blocked("企业资质和业绩须有资信库依据。");
  if (
    hardRequirement &&
    (sourceKind !== "tender" ||
      !evidence.tender.some((text) => text.includes(value)))
  )
    return blocked("未在起草所用的招标材料中找到这项硬性承诺。");
  if (sourceKind === "knowledge") {
    const alias = item.sourceNote.match(/\bknowledge-(\d+)\b/u);
    const matches = evidence.knowledge.filter(
      ({ text }, index) =>
        (!alias || Number(alias[1]) === index + 1) && text.includes(value),
    );
    const [source] = matches;
    if (
      !source ||
      matches.some((match) => match.documentId !== source.documentId)
    )
      return blocked("无法从本次知识片段确定取值出处，请核对原件。");
    const {
      documentId,
      documentTitle,
      documentVersion: version,
      location,
    } = source;
    const note = ["v" + version, location, documentTitle].join(" · ");
    return {
      ...result,
      sourceNote: note.slice(0, 200),
      knowledgeRef: { documentId, version },
    };
  }
  return result;
}

/** 模型回复经校验后按缺值方式落成候选；补全与否由程序决定，不由模型决定。 */
export function toDraftCandidates(
  reply: FactDraftReply,
  strategy: FactMissingStrategy,
  evidence: FactDraftEvidence,
): FactDraftCandidateGroup[] {
  return reply.groups.map(({ title, items }) => ({
    title,
    items: items.map((item) => candidate(title, item, strategy, evidence)),
  }));
}

export function checkFactDraftReply(
  responseText: string,
  strategy: FactMissingStrategy,
  evidence: FactDraftEvidence,
): FactDraftReplyCheck {
  if (Buffer.byteLength(responseText, "utf8") > maxResponseBytes)
    return { status: "invalid_output", reason: "size" };
  let value: unknown;
  try {
    value = JSON.parse(responseText);
  } catch {
    return { status: "invalid_output", reason: "schema" };
  }
  const checked = checkReply(value);
  if (!checked.ok) return { status: "invalid_output", reason: checked.reason };
  // 模型不得在候选里写出证件号、联系方式或财务信息。
  if (
    checked.reply.groups.some(
      ({ title, items }) =>
        containsLabeledSensitiveText(title) ||
        items.some(({ label, value, sourceNote }) =>
          containsLabeledSensitiveText([label, value, sourceNote].join("\n")),
        ),
    )
  )
    return { status: "invalid_output", reason: "sensitive_output" };
  return {
    status: "ready",
    groups: toDraftCandidates(checked.reply, strategy, evidence),
  };
}
