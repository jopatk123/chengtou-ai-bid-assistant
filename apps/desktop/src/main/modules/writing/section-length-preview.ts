import { createHash } from "node:crypto";
import {
  countSectionText,
  type SectionLengthBlocker,
  type SectionLengthDirection,
} from "@chengtou/contracts";
import {
  buildMessages,
  checkReply,
  outputSchema,
  promptId,
} from "../../../../../../packages/prompts/src/writing.lengthAdjust/v2";
import {
  sectionFigureSignatures,
  sectionPreviewBlocks,
  sectionPreviewParagraphs,
} from "../../infra/content/section-html-blocks";
import { convertModelSectionMarkdown } from "./model-section-markdown";
import type { SectionLengthMaterial } from "./section-length-material";
import type { SectionFactRef } from "./section-model-material";

type Material = Extract<SectionLengthMaterial, { status: "ready" }>;
type Request = {
  /** Identification for local consistency checks only, not permission to send. */
  requestKey: string;
  /** Provider-independent preview bytes, not an HTTP request. */
  requestJson: string;
  messages: ReturnType<typeof buildMessages>;
  sources: Material["sources"];
  factRefs: Material["factRefs"];
  hasTable: boolean;
  /** 当前正文里的配图签名，按出现顺序。 */
  figures: string[];
  currentWords: number;
  targetWords: number;
  direction: SectionLengthDirection;
};
type Prepared =
  | { status: "blocked"; reason: SectionLengthBlocker | "request_limit" }
  | ({ status: "ready" } & Request);
type Review =
  | {
      status: "ready";
      html: string;
      markdown: string;
      citations: Material["sources"];
      facts: SectionFactRef[];
      words: number;
    }
  | {
      status: "invalid_output";
      reason:
        | "schema"
        | "size"
        | "citation"
        | "fact"
        | "table_changed"
        | "figure_changed"
        | "length_direction";
    }
  | { status: "invalid_output"; reason: "markup"; line: number };

const maxRequestBytes = 128 * 1024;
const maxResponseBytes = 256 * 1024;

export function prepareSectionLengthPreview(
  material: SectionLengthMaterial,
): Prepared {
  if (material.status !== "ready")
    return { status: "blocked", reason: material.reason };
  const messages = buildMessages(material);
  const requestJson = JSON.stringify({ promptId, messages, outputSchema });
  if (Buffer.byteLength(requestJson, "utf8") > maxRequestBytes)
    return { status: "blocked", reason: "request_limit" };
  return {
    status: "ready",
    requestKey: createHash("sha256")
      .update(
        JSON.stringify([
          "section-length-preview:v2",
          material.reviewKey,
          requestJson,
        ]),
      )
      .digest("hex"),
    requestJson,
    messages,
    sources: material.sources,
    factRefs: material.factRefs,
    hasTable: material.hasTable,
    figures: material.figures,
    currentWords: material.data.currentWords,
    targetWords: material.data.targetWords,
    direction: material.data.direction,
  };
}

/** Validate a synthetic response. The result is only stored by the runner. */
export function checkSectionLengthReply(
  chapterId: string,
  request: Extract<Prepared, { status: "ready" }>,
  responseJson: string,
): Review {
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
  // 调整只改长度：表格的有无必须与当前正文一致。
  if (converted.html.includes("<table ") !== request.hasTable)
    return { status: "invalid_output", reason: "table_changed" };
  const blocks = sectionPreviewBlocks(converted.html);
  // 配图必须逐块保持原样：增删、改提示词或改资源编号都会让图片与正文对不上。
  if (
    JSON.stringify(sectionFigureSignatures(blocks)) !==
    JSON.stringify(request.figures)
  )
    return { status: "invalid_output", reason: "figure_changed" };
  const words = countSectionText(sectionPreviewParagraphs(blocks));
  const longer = words > request.currentWords;
  if (longer !== (request.direction === "expand"))
    return { status: "invalid_output", reason: "length_direction" };
  return {
    status: "ready",
    html: converted.html,
    markdown: checked.reply.body,
    citations: checked.reply.citationIds.map((id) => sources.get(id)!),
    facts: checked.reply.factIds.map((id) => factRefs.get(id)!.ref),
    words,
  };
}
