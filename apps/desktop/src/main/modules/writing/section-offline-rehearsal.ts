import type {
  OfflineRehearsalRequest,
  OfflineRehearsalResult,
  OfflineRehearsalState,
} from "@chengtou/contracts";
import { validateSectionHtml } from "../../infra/content/section-html";
import {
  generateAndSaveOfflineSectionCandidate,
  readOfflineSectionCandidate,
} from "./section-offline-candidate";

type Simulator = Parameters<typeof generateAndSaveOfflineSectionCandidate>[3];

function escapeText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r\n?|\n/gu, "<br>");
}

const simulate: Simulator = async (request) => {
  const scoreNames = request.mappedScores.slice(0, 3).map(({ name }) => name);
  const text = [
    "离线演练：本内容用于验证写作流程，不是投标正文。",
    "章节：" + request.chapterTitle,
    "写作重点：" + request.plan.focus,
    "计划篇幅：" + request.plan.targetWords + " 字。",
    "已确认服务期限：" + request.confirmedServicePeriod,
    scoreNames.length
      ? "本章评分关注：" +
        scoreNames.join("、") +
        (request.mappedScores.length > 3 ? "等。" : "。")
      : "本章当前没有适用的技术评分映射。",
  ];
  return {
    format: "html",
    body: text
      .map(
        (part, index) =>
          '<!-- yibiao:block -->\n<p id="' +
          request.blockIdPrefix +
          "-b" +
          (index + 1) +
          '">' +
          escapeText(part) +
          "</p>",
      )
      .join("\n\n"),
    citationIds: request.excerpts.slice(0, 4).map(({ id }) => id),
  };
};

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

function reviewText(html: string): string[] {
  const validation = validateSectionHtml(html);
  if (!validation.ok) throw new Error("离线候选正文无法安全读取。");
  return validation.blocks.map(({ start, end }) =>
    html
      .slice(start, end)
      .replace(/<br[ \t]*\/?>|<\/li>/gu, "\n")
      .replace(/<[^>]+>/gu, "")
      .replace(
        /&(amp|lt|gt|quot|apos|nbsp|#(?:[0-9]+|[xX][a-fA-F0-9]+));/gu,
        (_, entity: string) => {
          if (!entity.startsWith("#")) return entities[entity];
          const hex = entity[1].toLowerCase() === "x";
          return String.fromCodePoint(
            Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10),
          );
        },
      )
      .trim(),
  );
}

export function readOfflineRehearsal(
  folder: string,
  chapterId: string,
): OfflineRehearsalState {
  const { candidate, input, needsReview } = readOfflineSectionCandidate(
    folder,
    chapterId,
  );
  return {
    input,
    needsReview,
    candidate: candidate && {
      id: candidate.id,
      savedAt: candidate.savedAt,
      origin: candidate.origin,
      paragraphs: reviewText(candidate.html),
      sources: candidate.citations.map(({ id, excerpt: { kind, source } }) => ({
        id,
        kind,
        source,
      })),
    },
  };
}

export async function runOfflineRehearsal(
  folder: string,
  chapterId: string,
  request: OfflineRehearsalRequest,
): Promise<OfflineRehearsalResult> {
  if (
    typeof request?.inputKey !== "string" ||
    !/^[a-f0-9]{64}$/.test(request.inputKey) ||
    (request.expectedCandidateId !== null &&
      (typeof request.expectedCandidateId !== "string" ||
        !/^[a-f0-9-]{36}$/.test(request.expectedCandidateId)))
  )
    return { status: "input_changed" };
  const result = await generateAndSaveOfflineSectionCandidate(
    folder,
    chapterId,
    request,
    simulate,
  );
  return result.status === "saved"
    ? { status: "saved", candidateId: result.candidate.id }
    : result;
}
