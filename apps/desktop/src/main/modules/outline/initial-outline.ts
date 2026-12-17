import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { plannedSections } from "./section-nodes";
import {
  type WorkMode,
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

function projectMode(folder: string): WorkMode {
  const db = new DatabaseSync(join(folder, "project.db"), { readOnly: true });
  try {
    return db.prepare("SELECT mode FROM project").get()?.mode as WorkMode;
  } finally {
    db.close();
  }
}

function sectionsFromReply(raw: unknown, aliases: Map<string, string>) {
  if (!Array.isArray(raw) || raw.length > 60) invalid();
  const pending = new Set(aliases.values());
  function parse(node: Record<string, unknown>, parent: boolean) {
    if (!node || typeof node !== "object") invalid();
    const { title, focus, scores } = node;
    if (
      typeof title !== "string" ||
      /^(技术响应|响应分组)\s*\d+$/u.test(title.trim())
    )
      invalid();
    if (parent) return { title };
    if (typeof focus !== "string" || !focus.trim() || !Array.isArray(scores))
      invalid();
    const scoreIds = scores.map((alias) => {
      const id = aliases.get(alias);
      if (!id) invalid();
      pending.delete(id);
      return id;
    });
    return { title, focus, scoreIds };
  }
  const nodes = raw.map((node) => {
    const children = node?.children ?? [];
    if (!Array.isArray(children) || children.length > 60) invalid();
    return {
      ...parse(node, children.length > 0),
      children: children.map((child) => {
        if (
          child?.children !== undefined &&
          (!Array.isArray(child.children) || child.children.length)
        )
          invalid();
        return parse(child, false);
      }),
    };
  });
  if (nodes.length && pending.size) invalid();
  return plannedSections(nodes);
}

export function resolveProposal(
  value: unknown,
  candidates: Pick<OutlineCandidate, "id" | "title">[],
  scores: TechnicalScore[],
  mode: WorkMode | "chapter" = "technical",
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
    // 单章生成遵从用户已确认的 AI 写作模式，避免按标题重新猜成商务模板。
    if (mode === "chapter" && candidate) {
      chapter.attribute = "technical";
      chapter.contentMode = "ai";
    }
    if (
      !chapterTakesScore(chapter.attribute) &&
      (mode === "technical" || row.scores.length || !candidate)
    )
      invalid();
    if (row.note !== undefined) {
      if (typeof row.note !== "string" || row.note.length > 200) invalid();
      if (row.note.trim()) chapter.note = row.note.trim();
    }
    const aliases = new Map<string, string>();
    const mapped = row.scores.map((alias: unknown) => {
      if (typeof alias !== "string") invalid();
      const score = remaining.get(alias);
      if (!score) invalid();
      remaining.delete(alias);
      aliases.set(alias, score.id);
      return { id: score.id, name: score.name, points: score.points };
    });
    const sections = sectionsFromReply(row.sections ?? [], aliases);
    if (sections.length) {
      if (chapter.contentMode !== "ai") invalid();
      chapter.sections = sections;
    }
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
  const mode = projectMode(folder);
  const { confirmedAt, analysisRevision, result } = technicalScores(folder);
  if (
    !confirmedAt ||
    !analysisRevision ||
    revision !== analysisRevision ||
    !result ||
    result.error ||
    readOutlineDraft(folder)
  )
    throw new Error("请先确认招标解析，且仅在尚无目录草稿时生成。");
  const candidates = outlineCandidates(
    folder,
    result.scopeVersion,
    confirmedAt,
  );
  const messages = buildMessages(
    candidates.map((c) => c.title),
    result.items,
    mode,
  );
  const value = await requestOutline(model, messages, send);
  if (
    technicalScores(folder).analysisRevision !== revision ||
    projectMode(folder) !== mode ||
    readOutlineDraft(folder)
  )
    throw new Error("解析、投标模式或目录已变化，请重新核对。");
  return resolveProposal(value, candidates, result.items, mode);
}

export async function requestOutline(
  model: TextModel,
  messages: ReturnType<typeof buildMessages>,
  send = completeText,
) {
  const material = messages[1].content;
  if (
    material.includes(model.apiKey) ||
    containsLabeledSensitiveText(material) ||
    Buffer.byteLength(material) > 128 * 1024
  )
    throw new Error("目录材料包含敏感值或过长，请核对。");
  const reply = await send(model, messages, 8192);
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
  return value;
}
