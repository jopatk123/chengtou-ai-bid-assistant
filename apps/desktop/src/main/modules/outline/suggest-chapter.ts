import { buildMessages } from "../../../../../../packages/prompts/src/outline.initial/v1";
import { completeText, type TextModel } from "../../infra/ai/chat-completions";
import { readOutlineSelection } from "../../outline-confirmation";
import { technicalScores } from "../../technical-scores";
import { readSuboutline } from "./suboutline";
import { requestOutline, resolveProposal } from "./initial-outline";

export async function suggestChapter(
  folder: string,
  rootId: string,
  confirmationId: string,
  snapshotId: string | null,
  model: TextModel,
  send = completeText,
) {
  function check() {
    const state = readSuboutline(folder, rootId);
    if (
      state.status !== "ready" ||
      state.outlineConfirmationId !== confirmationId ||
      (state.saved?.id ?? null) !== snapshotId
    )
      throw new Error("目录已变化，请刷新后重新生成。");
    return state.saved?.nodes ?? [];
  }
  const original = check();
  const { confirmation } = readOutlineSelection(folder);
  const root = confirmation?.snapshot.chapters.find((n) => n.id === rootId);
  if (
    !root ||
    !confirmation ||
    confirmation.id !== confirmationId ||
    root.contentMode !== "ai"
  )
    throw new Error("请选择已确认的 AI 写作章节。");
  const ids = new Set(
    confirmation.snapshot.coverage.flatMap(({ scoreId, decision }) =>
      decision?.kind === "chapter" && decision.chapterId === rootId
        ? [scoreId]
        : [],
    ),
  );
  const analysis = technicalScores(folder);
  if (analysis.analysisRevision !== confirmation.snapshot.analysisRevision)
    throw new Error("解析已变化，请刷新。");
  const scores = analysis.result?.items.filter((s) => ids.has(s.id)) ?? [];
  const reply = await requestOutline(
    model,
    buildMessages([root.title], scores, "chapter"),
    send,
  );
  check();
  const proposal = resolveProposal(reply, [root], scores, "chapter");
  const { chapter } = proposal.chapters[0];
  if (
    proposal.chapters.length !== 1 ||
    chapter.id !== root.id ||
    !chapter.sections?.length
  )
    throw new Error("未生成本章小节，请重试。");
  return chapter.sections.map((node) => {
    const old = original.find((o) => o.title === node.title);
    return {
      ...node,
      id: old?.id,
      children: node.children.map((child) => ({
        ...child,
        id: old?.children.find((o) => o.title === child.title)?.id,
      })),
    };
  });
}
