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
import type { FactDraftBasis } from "./fact-draft-basis";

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

function candidate(
  groupTitle: string,
  item: FactDraftReplyItem,
  strategy: FactMissingStrategy,
): FactDraftCandidate {
  const blocked =
    item.sourceKind === "ai" &&
    (blockedCategories.has(item.category) || item.hardRequirement);
  return {
    groupTitle,
    label: item.label,
    category: item.category,
    value: blocked ? null : item.value,
    sourceKind: item.sourceKind,
    sourceNote: item.sourceNote,
    hardRequirement: item.hardRequirement,
    strategy,
    ...(blocked && {
      blockedReason: "人员、资质、业绩、报价和招标硬性要求的承诺不补全。",
    }),
  };
}

/** 模型回复经校验后按缺值方式落成候选；补全与否由程序决定，不由模型决定。 */
export function toDraftCandidates(
  reply: FactDraftReply,
  strategy: FactMissingStrategy,
): FactDraftCandidateGroup[] {
  return reply.groups.map(({ title, items }) => ({
    title,
    items: items.map((item) => candidate(title, item, strategy)),
  }));
}

export function checkFactDraftReply(
  responseText: string,
  strategy: FactMissingStrategy,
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
  if (containsLabeledSensitiveText(responseText))
    return { status: "invalid_output", reason: "sensitive_output" };
  return {
    status: "ready",
    groups: toDraftCandidates(checked.reply, strategy),
  };
}
