import {
  chapterDraftFromCandidate,
  chapterTakesScore,
  type OutlineCandidate,
  type TechnicalScore,
  type InitialOutlineProposal,
} from "@chengtou/contracts";
import { buildMessages } from "../../../../../../packages/prompts/src/outline.initial/v1";
import { completeText, type TextModel } from "../../infra/ai/chat-completions";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { outlineCandidates } from "../../outline-candidates";
import { newManualChapterId, readOutlineDraft } from "../../outline-draft";
import { technicalScores } from "../../technical-scores";

function invalid(): never {
  throw new Error("AI 建议缺少评分、重复分配或章节无效，请重新生成。");
}

export function resolveProposal(
  value: unknown,
  candidates: OutlineCandidate[],
  scores: TechnicalScore[],
): InitialOutlineProposal {
  if (
    !value ||
    typeof value !== "object" ||
    !("chapters" in value) ||
    !Array.isArray(value.chapters) ||
    !value.chapters.length ||
    value.chapters.length > 200
  )
    invalid();
  const available = new Map(candidates.map((c, i) => ["T" + (i + 1), c]));
  const remaining = new Map(scores.map((s, i) => ["S" + (i + 1), s]));
  const titles = new Set<string>();
  const chapters = value.chapters.map((row) => {
    if (
      !row ||
      typeof row.reason !== "string" ||
      !row.reason.trim() ||
      row.reason.length > 120 ||
      !Array.isArray(row.scores)
    )
      invalid();
    const candidate = available.get(row.candidate);
    if (!candidate && row.candidate !== null) invalid();
    available.delete(row.candidate);
    const title =
      candidate?.title ??
      (typeof row.title === "string" ? row.title.trim() : "");
    if (
      !title ||
      title.length > 80 ||
      titles.has(title) ||
      (!candidate && !row.scores.length)
    )
      invalid();
    titles.add(title);
    const chapter = chapterDraftFromCandidate(
      candidate ?? {
        id: newManualChapterId(),
        title,
      },
    );
    if (!chapterTakesScore(chapter.attribute)) invalid();
    const mapped = row.scores.map((alias: unknown) => {
      if (typeof alias !== "string") invalid();
      const score = remaining.get(alias);
      if (!score) invalid();
      remaining.delete(alias);
      return { id: score.id, name: score.name };
    });
    return {
      chapter,
      reason: row.reason.trim(),
      scores: mapped,
      added: !candidate,
    };
  });
  if (remaining.size) invalid();
  return { chapters, excluded: [...available.values()].map((c) => c.title) };
}

export async function suggestInitialOutline(
  folder: string,
  revision: string,
  model: TextModel,
  send = completeText,
) {
  const { confirmedAt, analysisRevision, result } = technicalScores(folder);
  if (
    !confirmedAt ||
    !analysisRevision ||
    revision !== analysisRevision ||
    !result?.items.length ||
    readOutlineDraft(folder)
  )
    throw new Error("请先确认技术评分，且仅在尚无目录草稿时生成。");
  const candidates = outlineCandidates(
    folder,
    result.scopeVersion,
    confirmedAt,
  );
  const messages = buildMessages(
    candidates.map((c) => c.title),
    result.items,
  );
  const material = messages[1].content;
  if (
    material.includes(model.apiKey) ||
    containsLabeledSensitiveText(material) ||
    Buffer.byteLength(material) > 128 * 1024
  )
    throw new Error("目录材料包含敏感值或过长，请核对。");
  const reply = await send(model, messages, 4096);
  if (!reply.ok)
    throw new Error(
      "目录模型调用失败，请检查模型连接后重试（" + reply.reason + "）。",
    );
  if (
    reply.content.includes(model.apiKey) ||
    containsLabeledSensitiveText(reply.content)
  )
    throw new Error("AI 返回了敏感内容，已丢弃。");
  let value: unknown;
  try {
    value = JSON.parse(reply.content);
  } catch {
    invalid();
  }
  if (
    technicalScores(folder).analysisRevision !== revision ||
    readOutlineDraft(folder)
  )
    throw new Error("解析或目录已变化，请重新核对。");
  return resolveProposal(value, candidates, result.items);
}
