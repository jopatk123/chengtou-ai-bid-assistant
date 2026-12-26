import type {
  SectionWritingContext,
  ServicePeriodFact,
  SourceBlock,
  WorkingCopy,
} from "@chengtou/contracts";
import { servicePeriodLabels } from "@chengtou/contracts";
import { collectResponseRequirements } from "./response-requirements";
import { scoreHeader } from "../outline/score-header";
import { labeledFields } from "../facts/labeled-fields";

type Evidence = Extract<SectionWritingContext, { status: "ready" }>;
type Source = ServicePeriodFact["source"];
type ExcerptKind =
  "technical_criterion" | "service_period" | "technical_requirement";
export type SectionSourceExcerpt = {
  kind: ExcerptKind;
  source: Source;
  text: string;
  truncated: boolean;
};

const maxExcerptCharacters = 1200;
const maxTotalCharacters = 12_000;
const maxExcerpts = 64;
function exactBlock(
  copy: WorkingCopy,
  source: Source,
): SourceBlock | undefined {
  const files = copy.files.filter(
    (file) =>
      file.id === source.fileId && file.generation === source.generation,
  );
  if (files.length !== 1) return;
  const blocks = files[0].blocks.filter(
    (block) => block.ordinal === source.ordinal,
  );
  return blocks.length === 1 ? blocks[0] : undefined;
}

function criterion(block: SourceBlock, row: number | undefined) {
  if (
    block.kind !== "table" ||
    row === undefined ||
    !Number.isSafeInteger(row) ||
    row < 2
  )
    return;
  const header = scoreHeader(block.rows ?? []);
  if (!header || header.criterionCol < 0 || row <= header.index + 1) return;
  return block.rows?.[row - 1]?.[header.criterionCol]?.trim();
}

function period(block: SourceBlock, row: number | undefined) {
  // Table citations must specify a physical row; never substitute the full table.
  if ((block.kind === "table") !== (row !== undefined)) return;
  const matches = labeledFields(block, servicePeriodLabels).filter(
    (field) => field.row === row,
  );
  return matches.length === 1 ? matches[0].value : undefined;
}

export function collectSectionSourceExcerpts(
  copy: WorkingCopy,
  evidence: Evidence,
  wantsTable = false,
):
  | {
      status: "ready";
      excerpts: SectionSourceExcerpt[];
      responseColumns?: string[];
    }
  | {
      status:
        | "requirements_incomplete"
        | "source_excerpt_unavailable"
        | "source_excerpt_limit";
    } {
  const requests: { kind: ExcerptKind; source: Source }[] = [
    { kind: "service_period", source: evidence.servicePeriod.source },
    ...evidence.scores.map(({ source }) => ({
      kind: "technical_criterion" as const,
      source,
    })),
  ];
  const seen = new Set<string>();
  const excerpts: SectionSourceExcerpt[] = [];
  let total = 0;
  for (const { kind, source } of requests) {
    const { fileId, generation, ordinal, row } = source;
    const key = JSON.stringify([kind, fileId, generation, ordinal, row]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (excerpts.length >= maxExcerpts)
      return { status: "source_excerpt_limit" };

    const block = exactBlock(copy, source);
    const fromBlock =
      block &&
      (kind === "service_period" ? period(block, row) : criterion(block, row));
    // PDF 等非表原文没有可定位的评分单元格时，使用已确认解析中的标准或工期原文。
    const fromConfirmed =
      block && block.kind !== "table"
        ? kind === "service_period"
          ? evidence.servicePeriod.value.trim()
          : evidence.scores
              .find(
                (item) =>
                  item.source.fileId === fileId &&
                  item.source.generation === generation &&
                  item.source.ordinal === ordinal &&
                  item.source.row === row,
              )
              ?.criterion.trim()
        : undefined;
    const value = fromBlock || fromConfirmed;
    if (!value) return { status: "source_excerpt_unavailable" };
    let text = "";
    let length = 0;
    let truncated = false;
    for (const char of value) {
      if (length === maxExcerptCharacters) {
        truncated = true;
        break;
      }
      text += char;
      length++;
    }
    total += length;
    if (total > maxTotalCharacters) return { status: "source_excerpt_limit" };
    excerpts.push({ kind, source, text, truncated });
  }
  if (wantsTable) {
    const result = collectResponseRequirements(copy, evidence);
    if (result.status !== "ready") return result;
    if (result.items.length) {
      const size = result.items.reduce(
        (n, item) => n + item.text.length,
        total,
      );
      if (
        excerpts.length + result.items.length > maxExcerpts ||
        size > maxTotalCharacters ||
        result.items.some((item) => item.text.length > maxExcerptCharacters)
      )
        return { status: "source_excerpt_limit" };
      return {
        status: "ready",
        excerpts: [...excerpts, ...result.items],
        responseColumns: result.columns ?? [
          "技术和服务要求",
          "投标响应",
          "是否偏离及说明",
        ],
      };
    }
  }
  return { status: "ready", excerpts };
}
