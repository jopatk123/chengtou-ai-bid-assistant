import * as responsePrompt from "../../../../../../packages/prompts/src/writing.response/v3";
import { assembleResponseTable } from "./response-table";
import { createHash } from "node:crypto";
import { isPlanFigureMethod, type PlanFigureMethod } from "@chengtou/contracts";
import {
  buildMessages,
  checkReply,
  outputSchema,
  promptId,
} from "../../../../../../packages/prompts/src/writing.section/v6";
import { sectionPreviewBlocks } from "../../infra/content/section-html-blocks";
import { convertModelSectionMarkdown } from "./model-section-markdown";
import {
  readSectionModelMaterial,
  type SectionFactRef,
  type SectionKnowledgeRef,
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
  response?: Material["data"];
  simulatedFactIds: string[];
  wantsTable: boolean;
  /** 计划允许的配图方式和数量上限；没有配图计划时方法为空、上限为 0。 */
  figures: { methods: PlanFigureMethod[]; quota: number };
  sources: Material["sources"];
  factRefs: Material["factRefs"];
  knowledgeRefs: Material["knowledgeRefs"];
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
      knowledge: SectionKnowledgeRef[];
    }
  | { status: "input_changed" }
  | {
      status: "invalid_output";
      reason:
        | "schema"
        | "size"
        | "citation"
        | "fact"
        | "knowledge"
        | "missing_table"
        | "unexpected_table"
        | "figure_unplanned"
        | "figure_method"
        | "figure_quota"
        | "figure_bound";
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
  const { wantsImage, figureMethods, figureQuota } = material.data.plan;
  const figures = wantsImage
    ? { methods: figureMethods, quota: figureQuota }
    : { methods: [], quota: 0 };
  const response = material.data.responseColumns ? material.data : undefined;
  const messages = response
    ? responsePrompt.buildMessages(material.materialJson)
    : buildMessages({
        materialJson: material.materialJson,
        figureMethods: figures.methods,
      });
  const requestJson = JSON.stringify({
    promptId: response ? responsePrompt.promptId : promptId,
    messages,
    outputSchema: response ? responsePrompt.outputSchema : outputSchema,
  });
  if (Buffer.byteLength(requestJson, "utf8") > maxRequestBytes)
    return { status: "blocked", reason: "request_limit" };
  const requestKey = createHash("sha256")
    .update(
      JSON.stringify([
        "section-model-preview:v6",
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
    ...(response && { response }),
    simulatedFactIds: material.data.facts
      .filter((f) => f.value.includes("【待复核】（模拟）"))
      .map((f) => f.id),
    wantsTable: material.data.plan.wantsTable,
    figures,
    sources: material.sources,
    factRefs: material.factRefs,
    knowledgeRefs: material.knowledgeRefs,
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
  const knowledgeRefs = new Map(
    request.knowledgeRefs.map((entry) => [entry.id, entry]),
  );
  const checked = checkReply(
    request.response ? assembleResponseTable(request.response, value) : value,
    [...sources.keys()],
    [...factRefs.keys()],
    [...knowledgeRefs.keys()],
  );
  if (!checked.ok) return { status: "invalid_output", reason: checked.reason };

  const note = "【待复核：本节引用模拟资料，请替换并核对原件】";
  const body = checked.reply.body;
  const markdown =
    !request.response &&
    checked.reply.factIds.some((id) => request.simulatedFactIds.includes(id)) &&
    !body.includes(note)
      ? note + "\n\n" + body
      : body;
  if (markdown.length > 100000)
    return { status: "invalid_output", reason: "size" };
  const converted = convertModelSectionMarkdown(chapterId, markdown);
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
  // 配图块与计划核对：计划决定有无、方式和数量；资源编号只能由程序绑定。
  const figures = sectionPreviewBlocks(converted.html).filter(
    (block) => block.kind === "figure",
  );
  if (figures.length > 0 && request.figures.quota === 0)
    return { status: "invalid_output", reason: "figure_unplanned" };
  if (figures.length > request.figures.quota)
    return { status: "invalid_output", reason: "figure_quota" };
  if (figures.some((figure) => figure.assetId !== null))
    return { status: "invalid_output", reason: "figure_bound" };
  if (
    figures.some(
      (figure) =>
        !isPlanFigureMethod(figure.generation) ||
        !request.figures.methods.includes(figure.generation),
    )
  )
    return { status: "invalid_output", reason: "figure_method" };
  return {
    status: "ready",
    requestKey: request.requestKey,
    html: converted.html,
    markdown,
    citations: checked.reply.citationIds.map((id) => sources.get(id)!),
    facts: checked.reply.factIds.map((id) => factRefs.get(id)!.ref),
    knowledge: checked.reply.knowledgeIds.map(
      (id) => knowledgeRefs.get(id)!.ref,
    ),
  };
}
