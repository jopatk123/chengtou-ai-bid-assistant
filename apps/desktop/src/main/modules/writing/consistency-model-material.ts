import { createHash } from "node:crypto";
import type { ConsistencyIssue } from "@chengtou/contracts";
import {
  buildMessages,
  checkReply,
  outputSchema,
  promptId,
  type ConsistencyReply,
} from "../../../../../../packages/prompts/src/writing.consistency/v1";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import type { ConsistencyModelBasis } from "./consistency-model-basis";
import { isConsistentStatement } from "./consistency-statements";

const maxRequestBytes = 256 * 1024;
const maxResponseBytes = 256 * 1024;

export type ConsistencyModelRequest =
  | {
      status: "blocked";
      reason: "outline_required" | "no_sections" | "request_limit";
    }
  | ({
      status: "ready";
      requestJson: string;
      messages: ReturnType<typeof buildMessages>;
    } & Extract<ConsistencyModelBasis, { status: "ready" }>);

export type ConsistencyModelReplyCheck =
  | { status: "ready"; issues: ConsistencyIssue[] }
  | {
      status: "invalid_output";
      reason:
        | "schema"
        | "size"
        | "limit"
        | "chapter"
        | "subject"
        | "sensitive_output";
    };

export function prepareConsistencyModelRequest(
  basis: ConsistencyModelBasis,
): ConsistencyModelRequest {
  if (basis.status !== "ready")
    return { status: "blocked", reason: basis.status };
  const messages = buildMessages(basis);
  const requestJson = JSON.stringify({ promptId, messages, outputSchema });
  if (Buffer.byteLength(requestJson, "utf8") > maxRequestBytes)
    return { status: "blocked", reason: "request_limit" };
  return { ...basis, status: "ready", messages, requestJson };
}

const squeeze = (text: string) => text.replace(/\s+/gu, "");

const issueId = (parts: string[]) =>
  createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 16);

/**
 * 模型回复逐条按材料复核后才成为冲突：摘录必须真的出现在送检的正文里，
 * 主体必须是材料里的台账主体，程序判定为同一口径的表述不采纳，
 * 程序已按同一处原文报出的冲突不重复列出。
 */
function toIssues(
  reply: ConsistencyReply,
  basis: Extract<ConsistencyModelBasis, { status: "ready" }>,
): ConsistencyIssue[] {
  const sections = new Map(
    basis.sections.map((section) => [section.alias, section] as const),
  );
  const reported = new Map<string, string[]>();
  for (const { subject, chapterId, excerpt } of basis.programIssues) {
    const key = JSON.stringify([subject, chapterId]);
    const list = reported.get(key) ?? [];
    list.push(squeeze(excerpt));
    reported.set(key, list);
  }

  const issues: ConsistencyIssue[] = [];
  const seen = new Set<string>();
  for (const item of reply.issues) {
    const section = sections.get(item.chapterId);
    const entry = basis.ledger.get(item.subject);
    if (!section || !entry) continue;
    const excerpt = squeeze(item.excerpt);
    if (
      !section.paragraphs.some((paragraph) =>
        squeeze(paragraph).includes(excerpt),
      )
    )
      continue;
    if (isConsistentStatement(entry.expected, item.found)) continue;
    const key = JSON.stringify([item.subject, section.chapterId]);
    if (
      (reported.get(key) ?? []).some(
        (known) => known && excerpt.includes(known),
      )
    )
      continue;
    const id = issueId([
      item.subject,
      section.chapterId,
      entry.expected,
      item.found,
      item.excerpt,
    ]);
    if (seen.has(id)) continue;
    seen.add(id);
    issues.push({
      id,
      subject: item.subject,
      expected: entry.expected,
      expectedOrigin: entry.origin,
      found: item.found,
      chapterId: section.chapterId,
      number: section.number,
      title: section.title,
      excerpt: item.excerpt,
    });
  }
  return issues;
}

export function checkConsistencyModelReply(
  responseText: string,
  basis: Extract<ConsistencyModelBasis, { status: "ready" }>,
): ConsistencyModelReplyCheck {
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
    basis.sections.map(({ alias }) => alias),
    [...basis.ledger.keys()],
  );
  if (!checked.ok) return { status: "invalid_output", reason: checked.reason };
  // 模型不得在结果里写出证件号、联系方式或财务信息。
  if (containsLabeledSensitiveText(responseText))
    return { status: "invalid_output", reason: "sensitive_output" };
  return { status: "ready", issues: toIssues(checked.reply, basis) };
}
