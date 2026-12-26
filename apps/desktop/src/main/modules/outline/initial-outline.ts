import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { plannedSections } from "./section-nodes";
import {
  type WorkMode,
  type OutlineAdjustment,
  chapterDraftFromCandidate,
  chapterTakesScore,
  type OutlineCandidate,
  type TechnicalScore,
  type InitialOutlineProposal,
} from "@chengtou/contracts";
import { buildMessages } from "../../../../../../packages/prompts/src/outline.initial/v1";
import { completeText, type TextModel } from "../../infra/ai/chat-completions";
import { textOutputLimit, withTextGeneration } from "../../infra/ai/glm-models";
import { containsLabeledSensitiveText } from "../../infra/privacy/labeled-sensitive";
import { outlineCandidates } from "./outline-candidates";
import { readOutlineSelection } from "./outline-confirmation";
import { newManualChapterId } from "./outline-draft";
import { technicalScores } from "./technical-scores";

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
  adjustment?: OutlineAdjustment,
) {
  const mode = projectMode(folder);
  const { confirmedAt, analysisRevision, result } = technicalScores(folder);
  if (
    !confirmedAt ||
    !analysisRevision ||
    revision !== analysisRevision ||
    !result ||
    result.error
  )
    throw new Error("请先确认招标解析。");
  const state = readOutlineSelection(folder, true);
  const work = state.workspace!;
  if (adjustment ? adjustment.key !== work.key : work.version > 0)
    throw new Error("目录已变化，请重新核对。");
  const current = work.chapters;
  const coverage = state.review?.coverage ?? [];
  const root = adjustment?.rootId
    ? current.find((c) => c.id === adjustment.rootId)
    : undefined;
  if (adjustment?.rootId && root?.contentMode !== "ai")
    throw new Error("请选择 AI 写作章节。");
  const repair = adjustment?.repair;
  const original = outlineCandidates(folder, result.scopeVersion, confirmedAt);
  const candidates = root
    ? [root]
    : repair
      ? current.filter((c) => chapterTakesScore(c.attribute))
      : [
          ...original.map((c) => current.find((row) => row.id === c.id) ?? c),
          ...current.filter((c) => !original.some((row) => row.id === c.id)),
        ];
  const scores = result.items.filter((s) => {
    const entry = coverage.find((e) => e.scoreId === s.id);
    if (root)
      return (
        entry?.decision?.kind === "chapter" &&
        entry.decision.chapterId === root.id
      );
    return repair
      ? state.review?.blockingScoreIds.includes(s.id)
      : entry?.status !== "not_applicable";
  });
  const scope = root ? "chapter" : mode;
  const messages = buildMessages(
    candidates.map((c) => c.title),
    scores,
    scope,
  );
  const weighted =
    scores.length > 0 &&
    scores.every((s) =>
      result.sources[s.sourceKey]?.block.rows?.[0]?.includes("原表权重"),
    );
  if (weighted && !adjustment)
    messages[0].content +=
      " 施工技术文件，points 为百分制内部权重。按施工难点、危大工程、绿色建筑等实际主题分章。每个评分项恰好对应一个独立二级小节，危大工程按清单分项，标题写出工序，禁止将多项合在一个小节。";
  if (current.length || adjustment?.instruction) {
    const instruction = adjustment?.instruction ?? "";
    if (typeof instruction !== "string" || instruction.length > 500)
      throw new Error("调整要求限 500 字。");
    messages[0].content += repair
      ? " 仅为缺失评分选择已有章节。只返回用到的章节，必须用 T 编号，不生成小节，sections 为空。"
      : " current 是现有目录。按 instruction 调整，优先保留未要求调整的内容，按分值及评分细则复杂程度安排展开深度。";
    messages[1].content = JSON.stringify({
      ...JSON.parse(messages[1].content),
      instruction,
      current: current
        .filter((c) => !root || root.id === c.id)
        .map((c) => ({
          title: c.title,
          scores: scores.flatMap((s, i) =>
            coverage.some(
              (e) =>
                e.scoreId === s.id &&
                e.decision?.kind === "chapter" &&
                e.decision.chapterId === c.id,
            )
              ? ["S" + (i + 1)]
              : [],
          ),
          sections: c.sections?.map((n) => ({
            title: n.title,
            children: n.children.map((child) => child.title),
          })),
        })),
    });
  }
  const value = await requestOutline(model, messages, send);
  if (
    technicalScores(folder).analysisRevision !== revision ||
    projectMode(folder) !== mode ||
    readOutlineSelection(folder, true).workspace?.key !== work.key
  )
    throw new Error("解析、投标模式或目录已变化，请重新核对。");
  const proposal = resolveProposal(value, candidates, scores, scope);
  if (weighted && !adjustment) ensureWeightedSections(proposal);
  if (
    root &&
    (proposal.chapters.length !== 1 ||
      proposal.chapters[0].chapter.id !== root.id ||
      !proposal.chapters[0].chapter.sections?.length)
  )
    throw new Error("未生成本章小节，请重试。");
  if (repair && proposal.chapters.some((c) => c.added))
    throw new Error("没有找到匹配章节，请先增加响应章节。");
  if (root || repair) {
    for (const row of proposal.chapters) {
      const old = current.find((c) => c.id === row.chapter.id)!;
      row.chapter = root ? { ...old, sections: row.chapter.sections } : old;
    }
    proposal.excluded = [];
  } else {
    for (const row of proposal.chapters) {
      const old = current.find((c) => c.id === row.chapter.id);
      if (old && old.contentMode === row.chapter.contentMode) {
        row.chapter.note = old.note ?? row.chapter.note;
        if (!row.chapter.sections) row.chapter.sections = old.sections;
      }
    }
  }
  return proposal;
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
  const reply = await send(
    withTextGeneration(model),
    messages,
    textOutputLimit,
  );
  if (!reply.ok) {
    if (reply.reason === "incomplete")
      throw new Error("目录生成达到输出长度上限，请稍后重试。");
    throw new Error(
      "目录模型调用失败，请检查模型连接后重试（" + reply.reason + "）。",
    );
  }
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

// 模型漏拆或合并评分项时仅重建受影响的章节，保留可用的单项写作要点。
export function ensureWeightedSections(proposal: InitialOutlineProposal) {
  for (const { chapter, scores } of proposal.chapters) {
    if (!scores.length || scores.length > 60 || chapter.contentMode !== "ai")
      continue;
    const leaves = (chapter.sections ?? []).flatMap((n) =>
      n.children.length ? n.children : [n],
    );
    const single = leaves.filter((n) => n.scoreIds?.length === 1);
    if (
      leaves.length === scores.length &&
      new Set(single.map((n) => n.scoreIds![0])).size === scores.length
    )
      continue;
    const titles = new Set<string>();
    chapter.sections = plannedSections(
      scores.map(({ id, name }, index) => {
        const matches = single.filter((n) => n.scoreIds?.[0] === id);
        // 同一评分被拆成多节时，不用第一节的局部标题代表整个评分。
        const topic =
          name
            .replace(/^(?:实施难点|危大工程清单)\d+[：:]/u, "")
            .replace(/[；;]$/u, "")
            .trim() || name;
        const base = matches.length === 1 ? matches[0].title : topic;
        let title = base.slice(0, 120);
        if (titles.has(title))
          title = base.slice(0, 106) + "（评分项" + (index + 1) + "）";
        titles.add(title);
        const focus = matches
          .map((n) => n.focus)
          .filter(Boolean)
          .join("；");
        return {
          title,
          focus: (
            focus || "围绕" + topic + "列明施工措施、检查节点及纠偏方法。"
          ).slice(0, 200),
          scoreIds: [id],
          children: [],
        };
      }),
    );
  }
}
