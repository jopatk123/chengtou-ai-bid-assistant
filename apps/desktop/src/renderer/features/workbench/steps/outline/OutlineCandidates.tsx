import type { OutlineSelectionState } from "@chengtou/contracts";
import type { ScoreItem } from "../../../../queries/viewModels";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { budgetOutline } from "./word-budget";
import { SectionEditor } from "./SectionEditor";
import { InitialOutline } from "./InitialOutline";
import {
  CHAPTER_ATTRIBUTES,
  chapterDraftFromCandidate,
  chapterDraftFromChapter,
  type OutlineCandidate,
  type OutlineDraft,
  type OutlineDraftChapter,
} from "@chengtou/contracts";
import { skipToken, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { SourceRef } from "../../SourceRef";
import {
  CHAPTER_ATTRIBUTE_LABEL,
  CONTENT_MODE_LABEL,
} from "../../../shared/labels";
import {
  allowedModes,
  appendChapter,
  moveChapter,
  removeChapter,
  renameChapter,
  reorderChapter,
  setChapterAttribute,
  setChapterMode,
  setChapterNote,
} from "./outline-chapters";
import {
  changeOutlineDraft,
  discardOutlineEdit,
  outlineDraftKey,
  saveOutlineEdit,
  useOutlineDraftEdit,
} from "./outline-draft-editor";

type EditorContext = {
  state?: OutlineSelectionState;
  scores: ScoreItem[];
  onPreview: (active: boolean) => void;
  mappingPending: boolean;
};
export function OutlineCandidates({
  state,
  scores,
  onPreview,
  mappingPending,
  projectId,
  scopeVersion,
  confirmedAt,
  analysisRevision,
}: EditorContext & {
  projectId: string;
  scopeVersion?: number;
  confirmedAt?: string;
  analysisRevision?: string;
}) {
  const draft = useQuery({
    queryKey: outlineDraftKey(projectId, scopeVersion, analysisRevision),
    queryFn: () => window.projects.readOutlineDraft(projectId),
    refetchOnMount: "always",
  });
  const savedDraft = draft.data;
  const oldDraft =
    savedDraft &&
    (savedDraft.needsReview ||
      savedDraft.scopeVersion !== scopeVersion ||
      savedDraft.analysisRevision !== analysisRevision)
      ? savedDraft
      : null;
  const candidates = useQuery({
    queryKey: ["outlineCandidates", projectId, scopeVersion, analysisRevision],
    queryFn:
      scopeVersion && confirmedAt && analysisRevision
        ? () =>
            window.projects.outlineCandidates(
              projectId,
              scopeVersion,
              confirmedAt,
            )
        : skipToken,
  });

  return (
    <Section
      title="投标文件目录"
      description={
        scopeVersion && confirmedAt && analysisRevision
          ? `已识别 ${candidates.data?.length ?? 0} 个格式章节 · ${scores.length} 项技术评分`
          : "确认招标解析后可在这里选章。"
      }
    >
      {draft.isError ? (
        <p role="alert">
          无法读取已保存的草稿。{" "}
          <Button onClick={() => draft.refetch()}>重试读取草稿</Button>
        </p>
      ) : draft.isPending ? (
        <p>正在读取草稿…</p>
      ) : (
        <>
          {oldDraft && (
            <div
              role="status"
              className="mb-4 rounded-md bg-stale-soft p-3 text-stale-fg"
            >
              <p className="font-semibold">旧草稿待复核</p>
              <p>投标范围或解析结果已变化，旧选章未套用到当前范围。</p>
              {oldDraft.chapters.length > 0 && (
                <ul aria-label="旧草稿选章" className="list-disc pl-5">
                  {oldDraft.chapters.map((chapter) => (
                    <li key={chapter.id}>{chapter.title}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {scopeVersion && confirmedAt && analysisRevision ? (
            candidates.isError ? (
              <p role="alert">
                读取候选失败，请核对解析确认状态。{" "}
                <Button onClick={() => candidates.refetch()}>
                  重试读取候选
                </Button>
              </p>
            ) : candidates.isPending ? (
              <p>正在读取投标文件格式…</p>
            ) : (
              <ChapterEditor
                state={state}
                scores={scores}
                onPreview={onPreview}
                mappingPending={mappingPending}
                projectId={projectId}
                scopeVersion={scopeVersion}
                confirmedAt={confirmedAt}
                analysisRevision={analysisRevision}
                candidates={candidates.data}
                draft={draft.data}
                needsReview={!!oldDraft}
              />
            )
          ) : null}
        </>
      )}
    </Section>
  );
}

function ChapterEditor({
  projectId,
  scopeVersion,
  confirmedAt,
  analysisRevision,
  candidates,
  draft,
  needsReview,
  state,
  scores,
  onPreview,
  mappingPending,
}: EditorContext & {
  projectId: string;
  scopeVersion: number;
  confirmedAt: string;
  analysisRevision: string;
  candidates: OutlineCandidate[];
  draft: OutlineDraft | null;
  needsReview: boolean;
}) {
  const key = outlineDraftKey(projectId, scopeVersion, analysisRevision);
  const edit = useOutlineDraftEdit(key);
  const work = state?.workspace;
  const synced = work?.version === (draft?.version ?? 0);
  const saved = needsReview
    ? []
    : synced && work
      ? work.chapters
      : (draft?.chapters.map(chapterDraftFromChapter) ?? []);
  const chapters: OutlineDraftChapter[] = edit?.request.chapters ?? saved;
  const [preview, setPreview] = useState(false);
  const [showCandidates, setShowCandidates] = useState(!draft);
  const selectedId = useWorkbenchUi((s) => s.selectedNodeId);
  const select = useWorkbenchUi((s) => s.selectNode);
  const active =
    chapters.find(
      (c) =>
        c.id === selectedId ||
        selectedId?.startsWith(c.id + ".") ||
        c.sections?.some(
          (n) =>
            (n.id === selectedId && !!selectedId) ||
            n.children.some((l) => l.id === selectedId && !!selectedId),
        ),
    ) ?? chapters[0];
  useEffect(() => {
    if (selectedId && active)
      (
        document.getElementById("section-" + selectedId) ??
        document.getElementById("chapter-" + active.id)
      )?.scrollIntoView({ block: "nearest" });
  }, [selectedId, active?.id]);
  const disabled =
    edit?.status === "saving" ||
    preview ||
    mappingPending ||
    (!synced && !edit && !!work && work.version < (draft?.version ?? 0));
  function linked(id: string) {
    return scores.filter((s) =>
      state?.review?.coverage.some(
        (item) =>
          item.scoreId === s.id &&
          item.decision?.kind === "chapter" &&
          item.decision.chapterId === id,
      ),
    );
  }
  const budgetRows = {
    excluded: [],
    chapters: chapters.map((chapter) => ({
      chapter,
      scores: linked(chapter.id),
      added: false,
      reason: "",
    })),
  };
  const limits = budgetOutline(budgetRows);
  const total = chapters.reduce(
    (sum, c) =>
      sum +
      (c.contentMode === "ai"
        ? (c.targetWords ??
          800 *
            (c.sections?.reduce(
              (n, s) => n + Math.max(1, s.children.length),
              0,
            ) || 1))
        : 0),
    0,
  );
  const duplicates = chapters.filter((c, i) =>
    chapters.some((other, j) => j < i && other.title.trim() === c.title.trim()),
  );
  const [dragging, setDragging] = useState<number | null>(null);

  function apply(next: OutlineDraftChapter[]) {
    const changed =
      next.length !== saved.length ||
      next.some(
        (chapter, index) =>
          JSON.stringify(chapter) !== JSON.stringify(saved[index] ?? null),
      );
    changeOutlineDraft(
      key,
      {
        scopeVersion,
        analysisConfirmedAt: confirmedAt,
        analysisRevision,
        expectedVersion: edit?.request.expectedVersion ?? draft?.version ?? 0,
        chapters: next,
      },
      changed,
      needsReview,
    );
  }

  const selected = new Set(chapters.map((chapter) => chapter.id));

  function toggle(candidate: OutlineCandidate, checked: boolean) {
    if (checked)
      return apply(
        appendChapter(chapters, chapterDraftFromCandidate(candidate)),
      );
    const index = chapters.findIndex(({ id }) => id === candidate.id);
    apply(index >= 0 ? removeChapter(chapters, index) : chapters);
  }

  return (
    <div className="space-y-4">
      {work && (
        <InitialOutline
          key={JSON.stringify(key)}
          projectId={projectId}
          revision={analysisRevision}
          scopeVersion={scopeVersion}
          confirmedAt={confirmedAt}
          work={work}
          review={state?.review}
          active={active}
          disabled={!!edit || !synced || mappingPending}
          onPreview={(value) => {
            setPreview(value);
            onPreview(value);
          }}
        />
      )}
      {duplicates.length > 0 && (
        <p role="status" className="text-stale-fg">
          请核对重复章名 · {duplicates.map((c) => c.title).join("、")}
        </p>
      )}
      <fieldset disabled={disabled} className="min-w-0 space-y-3">
        {!candidates.length && !chapters.length && (
          <p>未识别出一级章节，可由 AI 补充或手工新增。</p>
        )}
        {!preview && limits.leaves > 0 && (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            AI 写作总字数
            <input
              key={total + "-" + limits.leaves}
              className="w-28 rounded border border-line bg-surface px-2 py-1"
              type="number"
              min={limits.min}
              max={limits.max}
              defaultValue={total || ""}
              placeholder={String(limits.total)}
              onBlur={(e) => {
                const field = e.currentTarget;
                if (!field.value || !field.validity.valid) {
                  field.value = total ? String(total) : "";
                  return;
                }
                if (field.valueAsNumber !== total)
                  apply(
                    budgetOutline(
                      budgetRows,
                      field.valueAsNumber,
                    ).proposal.chapters.map((r) => r.chapter),
                  );
              }}
            />
            <span className="text-xs text-fg-muted">
              {limits.leaves} 个写作小节 · 修改后按分值和小节数分配
            </span>
          </label>
        )}
        {!!candidates.length && (
          <details
            open={showCandidates}
            onToggle={(e) => setShowCandidates(e.currentTarget.open)}
          >
            <summary className="cursor-pointer text-sm text-accent-text">
              从招标原文选章（{candidates.length}）
            </summary>
            <ol
              aria-label="一级目录候选"
              className="list-decimal space-y-1 pl-5"
            >
              {candidates.map((candidate) => (
                <li key={candidate.id}>
                  <label className="mr-2 inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="accent-accent"
                      checked={selected.has(candidate.id)}
                      disabled={disabled}
                      onChange={(event) =>
                        toggle(candidate, event.currentTarget.checked)
                      }
                    />
                    {candidate.title}
                  </label>
                  <SourceRef target={candidate.source} />
                </li>
              ))}
            </ol>
          </details>
        )}

        <div>
          {!!chapters.length && (
            <p className="mb-1.5 text-xs font-medium text-fg-muted">
              点击章名编辑 · 拖动调整导出顺序
            </p>
          )}
          <ol aria-label="已选章节" className="space-y-2">
            {chapters.map((chapter, index) => (
              <li
                key={chapter.id}
                id={"chapter-" + chapter.id}
                draggable={!disabled}
                onDragStart={() => setDragging(index)}
                onDragEnd={() => setDragging(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragging === null || dragging === index) return;
                  apply(reorderChapter(chapters, dragging, index));
                  setDragging(null);
                }}
                className={
                  "rounded-md border border-line bg-surface p-2.5 " +
                  (dragging === index ? "opacity-60" : "")
                }
              >
                <button
                  type="button"
                  aria-expanded={active === chapter}
                  className="flex w-full flex-wrap items-center gap-2 rounded px-2 py-2 text-left text-sm font-medium hover:bg-subtle aria-expanded:bg-accent-soft"
                  onClick={() => select(chapter.id)}
                  onDoubleClick={() =>
                    document.getElementById("title-" + chapter.id)?.focus()
                  }
                >
                  <span>
                    {active === chapter ? "▾" : "▸"} {index + 1}.{" "}
                    {chapter.title}
                  </span>
                  <span className="ml-auto text-xs text-accent-text">
                    {linked(chapter.id)
                      .map((s) => s.name + " " + s.points + " 分")
                      .join(" · ")}
                  </span>
                  <span className="text-xs text-fg-muted">
                    {chapter.sections?.length
                      ? chapter.sections.reduce(
                          (n, s) => n + Math.max(1, s.children.length),
                          0,
                        ) + " 节 · "
                      : ""}
                    {chapter.contentMode === "ai" && chapter.targetWords
                      ? chapter.targetWords + " 字"
                      : CONTENT_MODE_LABEL[chapter.contentMode]}
                  </span>
                </button>
                {active === chapter && (
                  <div className="mt-2 flex items-start gap-2">
                    <span
                      aria-hidden
                      className="pt-1.5 font-mono text-2xs text-fg-subtle tabular-nums"
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          id={"title-" + chapter.id}
                          aria-label={`第 ${index + 1} 章标题`}
                          className="min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-2 py-1 text-sm text-fg"
                          maxLength={80}
                          value={chapter.title}
                          disabled={disabled}
                          onChange={(event) =>
                            apply(
                              renameChapter(
                                chapters,
                                index,
                                event.currentTarget.value,
                              ),
                            )
                          }
                        />
                        <select
                          aria-label={`第 ${index + 1} 章属性`}
                          className="rounded-md border border-line-strong bg-surface px-1.5 py-1 text-xs text-fg"
                          value={chapter.attribute}
                          disabled={disabled}
                          onChange={(event) =>
                            apply(
                              setChapterAttribute(
                                chapters,
                                index,
                                event.target
                                  .value as OutlineDraftChapter["attribute"],
                              ),
                            )
                          }
                        >
                          {CHAPTER_ATTRIBUTES.map((attribute) => (
                            <option key={attribute} value={attribute}>
                              {CHAPTER_ATTRIBUTE_LABEL[attribute]}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`第 ${index + 1} 章内容模式`}
                          className="rounded-md border border-line-strong bg-surface px-1.5 py-1 text-xs text-fg"
                          value={chapter.contentMode}
                          disabled={disabled}
                          onChange={(event) =>
                            apply(
                              setChapterMode(
                                chapters,
                                index,
                                event.target
                                  .value as OutlineDraftChapter["contentMode"],
                              ),
                            )
                          }
                        >
                          {allowedModes(chapter.attribute).map((mode) => (
                            <option key={mode} value={mode}>
                              {CONTENT_MODE_LABEL[mode]}
                            </option>
                          ))}
                        </select>
                        <Button
                          size="sm"
                          aria-label={`上移第 ${index + 1} 章`}
                          disabled={disabled || index === 0}
                          onClick={() =>
                            apply(moveChapter(chapters, index, -1))
                          }
                        >
                          上移
                        </Button>
                        <Button
                          size="sm"
                          aria-label={`下移第 ${index + 1} 章`}
                          disabled={disabled || index === chapters.length - 1}
                          onClick={() => apply(moveChapter(chapters, index, 1))}
                        >
                          下移
                        </Button>
                        <Button
                          size="sm"
                          aria-label={`移出第 ${index + 1} 章`}
                          disabled={disabled}
                          onClick={() => apply(removeChapter(chapters, index))}
                        >
                          移出
                        </Button>
                      </div>
                      {chapter.contentMode === "ai" && (
                        <label className="flex items-center gap-2 text-xs text-fg-muted">
                          本章预算
                          <input
                            key={chapter.targetWords ?? "auto"}
                            className="w-24 rounded border border-line px-2 py-1"
                            type="number"
                            min={100}
                            max={600000}
                            disabled={disabled}
                            defaultValue={chapter.targetWords ?? ""}
                            placeholder="自动"
                            onBlur={(e) => {
                              const input = e.currentTarget;
                              if (!input.validity.valid) {
                                input.value = String(chapter.targetWords ?? "");
                                return;
                              }
                              const value = input.value
                                ? input.valueAsNumber
                                : undefined;
                              if (value !== chapter.targetWords)
                                apply(
                                  chapters.map((c, i) =>
                                    i === index
                                      ? { ...c, targetWords: value }
                                      : c,
                                  ),
                                );
                            }}
                          />{" "}
                          字
                        </label>
                      )}
                      <input
                        aria-label={`第 ${index + 1} 章写作要求`}
                        maxLength={200}
                        placeholder="写作要求（可选）"
                        className="w-full rounded-md border border-line bg-subtle px-2 py-1 text-xs text-fg-muted"
                        value={chapter.note ?? ""}
                        disabled={disabled}
                        onChange={(event) =>
                          apply(
                            setChapterNote(chapters, index, event.target.value),
                          )
                        }
                      />
                      <SectionEditor
                        rootId={chapter.id}
                        budget={
                          chapter.contentMode === "ai"
                            ? chapter.targetWords
                            : undefined
                        }
                        nodes={chapter.sections ?? []}
                        scores={linked(chapter.id)}
                        setNodes={(sections) =>
                          apply(
                            chapters.map((c) =>
                              c.id === chapter.id
                                ? {
                                    ...c,
                                    sections,
                                    sectionBase: c.sectionBase ?? null,
                                  }
                                : c,
                            ),
                          )
                        }
                      />
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
          {chapters.length === 0 && (
            <p className="text-sm text-fg-muted">
              尚未选入任何章节，确认目录前至少要保留一章。
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={disabled}
            onClick={() => {
              const id = manualChapterId();
              select(id);
              apply(
                appendChapter(chapters, {
                  id,
                  title: `新增章节 ${chapters.length + 1}`,
                  contentMode: "ai",
                  attribute: "general",
                }),
              );
            }}
          >
            新增章节
          </Button>
          {needsReview &&
            edit?.status !== "conflict" &&
            edit?.status !== "failed" && (
              <Button
                variant="primary"
                disabled={edit?.status !== "review"}
                onClick={() => saveOutlineEdit(key)}
              >
                保存并替换旧草稿
              </Button>
            )}
          <span role="status">
            {edit?.status === "scheduled" || edit?.status === "saving"
              ? "正在保存草稿…"
              : edit
                ? `已改为 ${chapters.length} 章，尚未保存`
                : draft && !needsReview
                  ? `草稿已保存 · ${saved.length} 章`
                  : needsReview
                    ? null
                    : "勾选或改动后自动保存草稿。"}
          </span>
        </div>
      </fieldset>
      {edit?.status === "conflict" && (
        <div className="space-y-2">
          <p role="alert">另一窗口已保存新草稿，请核对后选择保留哪一份。</p>
          <p>已保存的章节</p>
          {edit.latest.chapters.length ? (
            <ul aria-label="另一窗口已保存的选章" className="list-disc pl-5">
              {edit.latest.chapters.map((chapter) => (
                <li key={chapter.id}>{chapter.title}</li>
              ))}
            </ul>
          ) : (
            <p>已保存的草稿没有章节。</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => discardOutlineEdit(key)}>
              采用已保存草稿
            </Button>
            <Button onClick={() => saveOutlineEdit(key, edit.latest.version)}>
              用本次编辑替换
            </Button>
          </div>
        </div>
      )}
      {edit?.status === "failed" && (
        <div className="space-y-2">
          <p role="alert">
            草稿保存失败，请检查标题是否为空、同级小节是否重名或超过 60 个节点。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => saveOutlineEdit(key)}>重试保存草稿</Button>
            <Button onClick={() => discardOutlineEdit(key)}>
              放弃本次修改
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 与主进程 `newManualChapterId` 同构；界面先生成 ID，保存时由主进程校验。 */
function manualChapterId(): string {
  return `manual:${crypto.randomUUID()}`;
}
