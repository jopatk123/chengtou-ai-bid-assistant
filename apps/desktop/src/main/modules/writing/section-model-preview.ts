import { createHash } from "node:crypto";
import {
  buildMessages,
  checkReply,
  outputSchema,
  promptId,
} from "../../../../../../packages/prompts/src/writing.section/v3";
import { convertModelSectionMarkdown } from "./model-section-markdown";
import {
  readSectionModelMaterial,
  type SectionFactRef,
  type SectionModelMaterial,
} from "./section-model-material";

type Material = Extract<SectionModelMaterial, { status: "ready" }>;
type Blocked =
  Exclude<SectionModelMaterial, Material>["status"] | "request_limit";
type Request = {
  /** Identification for local consistency checks only, not permission to send. */
  requestKey: string;
  /** Provider-independent preview bytes, not an HTTP request. */
  requestJson: string;
  messages: ReturnType<typeof buildMessages>;
  wantsTable: boolean;
  sources: Material["sources"];
  factRefs: Material["factRefs"];
};
type Prepared =
  { status: "blocked"; reason: Blocked } | ({ status: "ready" } & Request);
type Review =
  | {
      status: "ready";
      requestKey: string;
      html: string;
      markdown: string;
      citations: Material["sources"];
      facts: SectionFactRef[];
    }
  | { status: "input_changed" }
  | {
      status: "invalid_output";
      reason:
        | "schema"
        | "size"
        | "citation"
        | "fact"
        | "missing_table"
        | "unexpected_table";
    }
  | { status: "invalid_output"; reason: "markup"; line: number };

const maxRequestBytes = 128 * 1024;
const maxResponseBytes = 256 * 1024;

export function readSectionModelPreview(
  folder: string,
  chapterId: string,
): Prepared {
  return prepareSectionModelPreview(
    readSectionModelMaterial(folder, chapterId),
  );
}

export function prepareSectionModelPreview(
  material: SectionModelMaterial,
): Prepared {
  if (material.status !== "ready")
    return { status: "blocked", reason: material.status };
  const messages = buildMessages(material);
  const requestJson = JSON.stringify({ promptId, messages, outputSchema });
  if (Buffer.byteLength(requestJson, "utf8") > maxRequestBytes)
    return { status: "blocked", reason: "request_limit" };
  const requestKey = createHash("sha256")
    .update(
      JSON.stringify([
        "section-model-preview:v3",
        material.reviewKey,
        requestJson,
      ]),
    )
    .digest("hex");
  return {
    status: "ready",
    requestKey,
    requestJson,
    messages,
    wantsTable: material.data.plan.wantsTable,
    sources: material.sources,
    factRefs: material.factRefs,
  };
}

/** Validate a synthetic response. This read-only preview must not save or adopt it. */
export function reviewSectionModelPreview(
  folder: string,
  chapterId: string,
  expectedRequestKey: string,
  responseJson: string,
): Review {
  if (!/^[a-f0-9]{64}$/.test(expectedRequestKey))
    return { status: "input_changed" };
  const request = readSectionModelPreview(folder, chapterId);
  if (request.status !== "ready" || request.requestKey !== expectedRequestKey)
    return { status: "input_changed" };
  return checkSectionModelReply(chapterId, request, responseJson);
}

export function checkSectionModelReply(
  chapterId: string,
  request: Extract<Prepared, { status: "ready" }>,
  responseJson: string,
): Exclude<Review, { status: "input_changed" }> {
  if (Buffer.byteLength(responseJson, "utf8") > maxResponseBytes)
    return { status: "invalid_output", reason: "size" };
  let value: unknown;
  try {
    value = JSON.parse(responseJson);
  } catch {
    return { status: "invalid_output", reason: "schema" };
  }
  const sources = new Map(request.sources.map((entry) => [entry.id, entry]));
  const factRefs = new Map(request.factRefs.map((entry) => [entry.id, entry]));
  const checked = checkReply(value, [...sources.keys()], [...factRefs.keys()]);
  if (!checked.ok) return { status: "invalid_output", reason: checked.reason };

  const converted = convertModelSectionMarkdown(chapterId, checked.reply.body);
  if (!converted.ok)
    return {
      status: "invalid_output",
      reason: "markup",
      line: converted.issue.line,
    };
  const hasTable = converted.html.includes("<table ");
  if (request.wantsTable && !hasTable)
    return { status: "invalid_output", reason: "missing_table" };
  if (!request.wantsTable && hasTable)
    return { status: "invalid_output", reason: "unexpected_table" };
  return {
    status: "ready",
    requestKey: request.requestKey,
    html: converted.html,
    markdown: checked.reply.body,
    citations: checked.reply.citationIds.map((id) => sources.get(id)!),
    facts: checked.reply.factIds.map((id) => factRefs.get(id)!.ref),
  };
}
