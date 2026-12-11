import {
  buildMessages,
  checkReply,
  outputSchema,
  promptId,
  type OutlineReviewReplyIssue,
} from "../../../../../../packages/prompts/src/outline.review/v1";
import type { OutlineReviewBasis } from "./outline-review-basis";

const maxRequestBytes = 128 * 1024;
const maxResponseBytes = 256 * 1024;

type ReadyBasis = Extract<OutlineReviewBasis, { status: "ready" }>;

export type OutlineReviewRequest =
  | {
      status: "blocked";
      reason: "outline_required" | "stale" | "request_limit";
    }
  | ({
      status: "ready";
      requestJson: string;
      messages: ReturnType<typeof buildMessages>;
    } & ReadyBasis);

export type OutlineReviewReplyCheck =
  | { status: "ready"; issues: OutlineReviewReplyIssue[] }
  | { status: "invalid_output"; reason: "schema" | "size" | "node" | "limit" };

export function prepareOutlineReviewRequest(
  basis: OutlineReviewBasis,
): OutlineReviewRequest {
  if (basis.status !== "ready")
    return { status: "blocked", reason: basis.status };
  const messages = buildMessages(basis);
  const requestJson = JSON.stringify({ promptId, messages, outputSchema });
  if (Buffer.byteLength(requestJson, "utf8") > maxRequestBytes)
    return { status: "blocked", reason: "request_limit" };
  return { ...basis, status: "ready", messages, requestJson };
}

export function checkOutlineReviewReply(
  responseText: string,
  nodeIds: readonly string[],
): OutlineReviewReplyCheck {
  if (Buffer.byteLength(responseText, "utf8") > maxResponseBytes)
    return { status: "invalid_output", reason: "size" };
  let value: unknown;
  try {
    value = JSON.parse(responseText);
  } catch {
    return { status: "invalid_output", reason: "schema" };
  }
  const checked = checkReply(value, nodeIds);
  if (!checked.ok) return { status: "invalid_output", reason: checked.reason };
  return { status: "ready", issues: checked.reply.issues };
}
