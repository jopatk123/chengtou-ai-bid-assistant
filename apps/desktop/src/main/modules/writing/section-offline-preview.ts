import { createHash } from "node:crypto";
import type { SectionPlanInput } from "@chengtou/contracts";
import { validateSectionHtml } from "../../infra/content/section-html";
import { convertSectionMarkdown } from "../../infra/content/section-markdown";
import {
  readSectionGenerationInput,
  type SectionGenerationInput,
} from "./section-generation-input";
import type { SectionSourceExcerpt } from "./section-source-excerpts";

type ReadyInput = Extract<SectionGenerationInput, { status: "ready" }>;
type ExcerptInput = Omit<SectionSourceExcerpt, "source"> & { id: string };
type OfflineRequest = {
  blockIdPrefix: string;
  chapterTitle: string;
  plan: SectionPlanInput;
  confirmedServicePeriod: string;
  mappedScores: { name: string; points: number; criterion: string }[];
  excerpts: ExcerptInput[];
};

/** The caller supplies a local simulator. No live model or IPC uses this preview. */
type OfflineProvider = (request: OfflineRequest) => Promise<unknown>;

export type OfflineSectionPreview =
  | {
      status: "blocked";
      reason: Exclude<SectionGenerationInput["status"], "ready">;
    }
  | { status: "input_changed" | "provider_failed" }
  | {
      status: "invalid_output";
      reason: "schema" | "size" | "citation" | "markup" | "block_scope";
      line?: number;
    }
  | {
      status: "ready";
      inputKey: string;
      planVersion: string;
      html: string;
      citations: { id: string; excerpt: SectionSourceExcerpt }[];
    };

function requestFor(input: ReadyInput, blockIdPrefix: string): OfflineRequest {
  return {
    blockIdPrefix,
    chapterTitle: input.evidence.chapter.title,
    plan: { ...input.plan.fields },
    confirmedServicePeriod: input.evidence.servicePeriod.value,
    mappedScores: input.evidence.scores.map(({ name, points, criterion }) => ({
      name,
      points,
      criterion,
    })),
    excerpts: input.excerpts.map(({ kind, text, truncated }, index) => ({
      id: "source-" + (index + 1),
      kind,
      text,
      truncated,
    })),
  };
}

function validateResult(
  raw: unknown,
  input: ReadyInput,
  blockIdPrefix: string,
): OfflineSectionPreview {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { status: "invalid_output", reason: "schema" };
  const keys = Object.keys(raw);
  if (
    keys.length !== 3 ||
    !["format", "body", "citationIds"].every((key) => Object.hasOwn(raw, key))
  )
    return { status: "invalid_output", reason: "schema" };
  const { format, body, citationIds } = raw as Record<string, unknown>;
  if (
    (format !== "html" && format !== "markdown") ||
    typeof body !== "string" ||
    !Array.isArray(citationIds)
  )
    return { status: "invalid_output", reason: "schema" };
  if (body.length > 100_000)
    return { status: "invalid_output", reason: "size" };
  if (!citationIds.length || citationIds.length > input.excerpts.length)
    return { status: "invalid_output", reason: "citation" };

  const known = new Map(
    input.excerpts.map((excerpt, index) => ["source-" + (index + 1), excerpt]),
  );
  const citations: { id: string; excerpt: SectionSourceExcerpt }[] = [];
  for (const id of citationIds) {
    if (typeof id !== "string")
      return { status: "invalid_output", reason: "citation" };
    const excerpt = known.get(id);
    if (!excerpt) return { status: "invalid_output", reason: "citation" };
    known.delete(id);
    citations.push({ id, excerpt });
  }

  let html = body;
  if (format === "markdown") {
    const converted = convertSectionMarkdown(body, blockIdPrefix);
    if (!converted.ok)
      return {
        status: "invalid_output",
        reason: "markup",
        line: converted.issue.line,
      };
    html = converted.html;
  }
  const validated = validateSectionHtml(html);
  if (!validated.ok)
    return {
      status: "invalid_output",
      reason: "markup",
      line: validated.issue.line,
    };
  if (validated.blocks.some(({ id }) => !id.startsWith(blockIdPrefix + "-")))
    return { status: "invalid_output", reason: "block_scope" };

  return {
    status: "ready",
    inputKey: input.inputKey,
    planVersion: input.plan.id,
    html,
    citations,
  };
}

export async function previewOfflineSectionDraft(
  folder: string,
  chapterId: string,
  expectedInputKey: string,
  provider: OfflineProvider,
): Promise<OfflineSectionPreview> {
  if (!/^[a-f0-9]{64}$/.test(expectedInputKey))
    return { status: "input_changed" };
  const input = readSectionGenerationInput(folder, chapterId);
  if (input.status !== "ready")
    return { status: "blocked", reason: input.status };
  if (input.inputKey !== expectedInputKey) return { status: "input_changed" };
  const prefix =
    "section-" +
    createHash("sha256").update(chapterId).digest("hex").slice(0, 24);
  let raw: unknown;
  try {
    raw = await provider(requestFor(input, prefix));
  } catch {
    return { status: "provider_failed" };
  }
  const latest = readSectionGenerationInput(folder, chapterId);
  if (latest.status !== "ready" || latest.inputKey !== expectedInputKey)
    return { status: "input_changed" };
  return validateResult(raw, input, prefix);
}
