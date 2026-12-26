import {
  countSectionText,
  periodNoun,
  type AdoptedSectionDraft,
  type SectionDraftCandidate,
  type StepStatus,
} from "@chengtou/contracts";
import { useWorkbench } from "../../../../queries/projects";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FileText, Pencil, Printer, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { sectionPlanOptions } from "../../../../queries/sectionPlan";
import { useOutlineSelection } from "../../../../queries/outlineSelection";
import { useDraftStyleId } from "../../../../stores/draftStyle";
import { useNavigation } from "../../../../stores/navigation";
import { SourceRef } from "../../SourceRef";
import { StepFrame } from "../StepFrame";
import { OfflineRehearsalPanel } from "./OfflineRehearsalPanel";
import { SectionBatchPanel } from "./SectionBatchPanel";
import { SectionAssets } from "./SectionAssets";
import { SectionBodyEditor } from "./SectionBodyEditor";
import { SectionEvidence } from "./SectionEvidence";
import { SectionLengthAdjustPanel } from "./SectionLengthAdjustPanel";
import { SectionLayoutPanel } from "./SectionLayoutPanel";
import { SectionModelMaterialPanel } from "./SectionModelMaterialPanel";
import { SectionPlanPanel } from "./SectionPlanPanel";
import { WritingConsistencyPanel } from "./WritingConsistencyPanel";
import { WritingConsistencyModelPanel } from "./WritingConsistencyModelPanel";
import { WritingWordCountPanel } from "./WritingWordCountPanel";

import { useWritingQueue } from "./WritingDirectory";
import { writingConsistencyOptions } from "../../../../queries/writingConsistency";
import { SectionBodyPreview } from "./SectionBodyPreview";

function DraftText({
  draft,
  body,
}: {
  draft: SectionDraftCandidate;
  body?: AdoptedSectionDraft["body"];
}) {
  const manual = body?.origin === "manual";
  return (
    <div className="space-y-3">
      {body?.blocks ? (
        <SectionBodyPreview blocks={body.blocks} />
      ) : (
        (body?.paragraphs ?? draft.paragraphs).map((paragraph, index) => (
          <p
            key={index}
            className="selectable whitespace-pre-wrap break-words text-fg"
          >
            {paragraph}
          </p>
        ))
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <span>
          {manual
            ? "原草稿依据"
            : draft.origin === "text_model"
              ? draft.model
              : "本地规则 · 未调用模型"}
        </span>
        {draft.origin === "text_model" ? (
          draft.citations.map(({ id, source }) => (
            <SourceRef key={id} target={source} />
          ))
        ) : (
          <SourceRef target={draft.source} />
        )}
      </div>
    </div>
  );
}

export function LocalSectionStep({
  projectId,
  analysisRevision,
  status,
}: {
  projectId: string;
  analysisRevision?: string;
  status: StepStatus;
}) {
  const noun = periodNoun(
    useWorkbench(projectId).data?.tenderKind ?? "service",
  );
  const outline = useOutlineSelection(projectId, true, analysisRevision);
  const { route, navigate } = useNavigation();
  const selectedId =
    route.name === "workbench" && route.step === "writing"
      ? route.chapterId
      : undefined;
  const tree = useQuery({
    queryKey: ["writing-outline", projectId, outline.data?.confirmation?.id],
    queryFn: () => window.projects.readWritingOutline(projectId),
    enabled: !!outline.data?.confirmation,
    refetchOnMount: "always",
  });
  const chapters = tree.data?.filter(({ isLeaf }) => isLeaf) ?? [];
  const id =
    chapters.find((chapter) => chapter.id === selectedId)?.id ??
    chapters[0]?.id;
  const { rows, counts } = useWritingQueue(
    projectId,
    !!outline.data?.confirmation,
  );
  const consistency = useQuery({
    ...writingConsistencyOptions(projectId),
    enabled: !!outline.data?.confirmation,
  });
  const index = rows.findIndex((row) => row.chapterId === id);
  const current = rows[index];
  const next = [...rows.slice(index + 1), ...rows.slice(0, index)].find(
    (row) => !row.done && row.chapterId !== id,
  );
  const advance = () => {
    if (next)
      navigate({
        name: "workbench",
        step: "writing",
        projectId,
        chapterId: next.chapterId,
      });
  };
  return (
    <StepFrame
      step="writing"
      status={status}
      description={
        counts.data
          ? `已采用 ${rows.filter((row) => row.done).length}/${rows.length} 节 · 正文 ${counts.data.totalWords} 字 · 待处理 ${rows.filter((row) => !row.done).length} 节`
          : "按目录生成并核对技术正文。"
      }
      actions={
        <Button
          size="sm"
          onClick={() =>
            navigate({ name: "workbench", projectId, step: "export" })
          }
        >
          复核与导出
        </Button>
      }
    >
      <div className="space-y-4 p-5">
        {outline.isError || tree.isError ? (
          <Notice tone="failed" icon={TriangleAlert} title="无法读取确认目录">
            <Button
              size="sm"
              onClick={() =>
                void Promise.all([outline.refetch(), tree.refetch()])
              }
            >
              重试读取
            </Button>
          </Notice>
        ) : outline.isPending ||
          (outline.data?.confirmation && tree.isPending) ? (
          <p role="status">正在读取已确认的目录…</p>
        ) : !id ? (
          <Notice tone="info" icon={FileText} title="请先确认一级目录">
            {`确认目录和${noun}后，才可起草本节正文。`}
          </Notice>
        ) : (
          <>
            {selectedId && selectedId !== id && (
              <p role="status">
                原小节已移出当前写作目录，现显示「{chapters[0]?.title}」。
              </p>
            )}
            {(outline.data?.needsReview ||
              chapters.find((chapter) => chapter.id === id)?.needsReview) && (
              <Notice
                tone="stale"
                icon={TriangleAlert}
                title="上次确认的目录已待复核"
              >
                可核对已保存的正文，但不能生成或采用新的候选。
              </Notice>
            )}
            <SectionBatchPanel
              projectId={projectId}
              enabled={!!outline.data?.confirmation}
            />
            <details className="space-y-3">
              <summary className="cursor-pointer text-sm text-fg-muted">
                全文统计与一致性检查{" "}
                {counts.data?.repeated?.length
                  ? " · " + counts.data.repeated.length + " 段重复"
                  : ""}{" "}
                {consistency.data?.issues.length
                  ? " · " + consistency.data.issues.length + " 处冲突"
                  : ""}
              </summary>
              <WritingWordCountPanel projectId={projectId} />
              <WritingConsistencyPanel projectId={projectId} />
              <WritingConsistencyModelPanel projectId={projectId} />
            </details>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3">
              <label className="flex flex-wrap items-center gap-2 text-sm">
                写作章节
                <select
                  className="max-w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-fg"
                  value={id}
                  onChange={(event) =>
                    navigate({
                      name: "workbench",
                      projectId,
                      step: "writing",
                      chapterId: event.currentTarget.value,
                    })
                  }
                >
                  {chapters.map((chapter) => (
                    <option key={chapter.id} value={chapter.id}>
                      {chapter.depth > 1 ? chapter.number + " " : ""}
                      {chapter.title}
                    </option>
                  ))}
                </select>
              </label>
              <Button size="sm" disabled={!next} onClick={advance}>
                下一待处理
              </Button>
            </div>
            {current?.reason && (
              <p className="rounded-md bg-stale-soft p-2 text-sm text-stale-fg">
                {current.reason}
              </p>
            )}
            <SectionModelMaterialPanel
              key={"material:" + id}
              onNext={next ? advance : undefined}
              projectId={projectId}
              chapterId={id}
              outlineConfirmationId={outline.data?.confirmation?.id}
              refreshingOutline={outline.isFetching}
            />
            <SectionDraftPanel
              key={"draft:" + id}
              projectId={projectId}
              chapterId={id}
              outlineConfirmationId={outline.data?.confirmation?.id}
              refreshingOutline={outline.isFetching}
            />
            <SectionEvidence
              projectId={projectId}
              chapterId={id}
              outlineConfirmationId={outline.data?.confirmation?.id}
              refreshingOutline={outline.isFetching}
            />
            <SectionPlanPanel
              key={"plan:" + id}
              projectId={projectId}
              chapterId={id}
              outlineConfirmationId={outline.data?.confirmation?.id}
              refreshingOutline={outline.isFetching}
            />
            <details className="space-y-3">
              <summary className="cursor-pointer text-sm text-fg-muted">
                离线演练工具
              </summary>{" "}
              <OfflineRehearsalPanel
                key={"rehearsal:" + id}
                projectId={projectId}
                chapterId={id}
                outlineConfirmationId={outline.data?.confirmation?.id}
                refreshingOutline={outline.isFetching}
              />
            </details>{" "}
            <SectionLayoutPanel
              key={"layout:" + id}
              projectId={projectId}
              chapterId={id}
              outlineConfirmationId={outline.data?.confirmation?.id}
              refreshingOutline={outline.isFetching}
            />
            <SectionLengthAdjustPanel
              key={"length:" + id}
              projectId={projectId}
              chapterId={id}
              outlineConfirmationId={outline.data?.confirmation?.id}
              refreshingOutline={outline.isFetching}
            />
          </>
        )}
      </div>
    </StepFrame>
  );
}

function SectionDraftPanel({
  projectId,
  chapterId,
  outlineConfirmationId,
  refreshingOutline,
}: {
  projectId: string;
  chapterId: string;
  outlineConfirmationId?: string;
  refreshingOutline: boolean;
}) {
  const noun = periodNoun(
    useWorkbench(projectId).data?.tenderKind ?? "service",
  );
  const client = useQueryClient();
  const [editing, setEditing] = useState<AdoptedSectionDraft["body"]>();
  const queryKey = ["sectionDraft", projectId, chapterId] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => window.projects.readSectionDraft(projectId, chapterId),
    refetchOnMount: "always",
  });
  const plan = useQuery(
    sectionPlanOptions(projectId, chapterId, outlineConfirmationId),
  );
  const targetWords =
    !plan.isFetching &&
    !plan.isError &&
    plan.data?.review.status === "ready" &&
    !plan.data.needsReview
      ? plan.data.saved?.plan.targetWords
      : undefined;
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey }),
      client.invalidateQueries({
        queryKey: ["section-batch-preview", projectId],
      }),
      client.invalidateQueries({ queryKey: ["workbench", projectId] }),
      client.invalidateQueries({ queryKey: ["projects"] }),
      client.invalidateQueries({ queryKey: ["localDraftExport", projectId] }),
    ]);
  const styleId = useDraftStyleId(projectId);
  const previewWord = useMutation({
    mutationFn: () =>
      window.projects.previewSectionWord(projectId, chapterId, styleId),
  });
  const mutation = useMutation({
    mutationFn: (
      action:
        | { kind: "generate"; token: string }
        | { kind: "adopt"; token: string; expectedBodyId: string | null },
    ) =>
      action.kind === "generate"
        ? window.projects.generateSectionCandidate(
            projectId,
            chapterId,
            action.token,
          )
        : window.projects.adoptSectionCandidate(
            projectId,
            chapterId,
            action.token,
            action.expectedBodyId,
          ),
    onSuccess: refresh,
    onError: refresh,
  });
  if (query.isError && !query.data)
    return (
      <Notice tone="failed" icon={TriangleAlert} title="无法读取正文草稿">
        <Button size="sm" onClick={() => void query.refetch()}>
          重试读取
        </Button>
      </Notice>
    );
  const draft = query.data;
  if (!draft) return <p role="status">正在读取章节正文…</p>;
  const {
    review,
    candidate,
    adopted,
    candidateNeedsReview,
    adoptedNeedsReview,
  } = draft;
  const busy =
    query.isFetching ||
    query.isError ||
    refreshingOutline ||
    mutation.isPending;
  const currentCandidate =
    candidate && !candidateNeedsReview ? candidate : null;
  const alreadyAdopted =
    !!currentCandidate &&
    currentCandidate.id === adopted?.candidate.id &&
    !adoptedNeedsReview;

  return (
    <div className="space-y-4">
      {mutation.isError && (
        <p role="alert" className="rounded-md bg-stale-soft p-3 text-stale-fg">
          操作未保存。请重新核对当前目录、事实与候选。
        </p>
      )}
      <Section
        title="已采用正文"
        description="手工编辑仅修改当前正文。预览沿用「复核与导出」所选模板，省略目录页，再次预览会覆盖本节预览文件。"
        actions={
          adopted ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                icon={Printer}
                disabled={busy || previewWord.isPending}
                onClick={() => previewWord.mutate()}
              >
                Word 预览
              </Button>
              {!adoptedNeedsReview && (
                <Button
                  icon={Pencil}
                  disabled={busy}
                  onClick={() => setEditing(adopted.body)}
                >
                  编辑正文
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {adopted ? (
          <div className="space-y-2">
            <Badge tone={adoptedNeedsReview ? "stale" : "done"}>
              {adoptedNeedsReview
                ? "已采用正文待复核"
                : adopted.body.origin === "manual"
                  ? "人工修订"
                  : "已采用草稿"}
            </Badge>
            <DraftText draft={adopted.candidate} body={adopted.body} />
            {!busy && !adoptedNeedsReview && (
              <div
                role="group"
                aria-label="正文字数"
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border border-line bg-subtle px-3 py-2"
              >
                <span className="text-sm font-medium tabular-nums text-fg">
                  正文 {countSectionText(adopted.body.paragraphs)} 字
                </span>
                {targetWords !== undefined && (
                  <span className="text-sm tabular-nums text-fg-muted">
                    计划 {targetWords} 字
                  </span>
                )}
                <span className="text-xs text-fg-muted">
                  汉字按个计，其他连续字母和数字按组计。
                </span>
              </div>
            )}
            <p className="text-xs text-fg-muted">
              {adopted.body.origin === "manual"
                ? `${formatDateTime(adopted.body.savedAt)} 修订`
                : `${formatDateTime(adopted.adoptedAt)} 采用`}
            </p>
          </div>
        ) : (
          <p className="text-fg-muted">本节尚无已采用正文。</p>
        )}
      </Section>
      {previewWord.data && previewWord.data.status !== "opened" && (
        <p role="status" className="text-sm text-stale-fg">
          {previewWord.data.status === "open_failed"
            ? "预览件已生成，但系统没能打开：" + previewWord.data.path
            : previewWord.data.status === "no_body"
              ? "本节还没有已采用正文，采用后再预览。"
              : previewWord.data.status === "evidence_required"
                ? `目录或${noun}待复核，请先复核后再预览。`
                : previewWord.data.status === "chapter_excluded"
                  ? "本节已不在当前写作目录里。"
                  : "导出样式模板不存在，请在「复核与导出」重新选择。"}
        </p>
      )}
      {previewWord.isError && (
        <p role="alert" className="text-sm text-stale-fg">
          无法生成预览，请稍后重试。
        </p>
      )}
      <SectionAssets
        key={adopted?.body.id ?? "empty"}
        projectId={projectId}
        chapterId={chapterId}
        body={adopted?.body}
        readOnly={busy || adoptedNeedsReview}
      />
      <details>
        <summary className="cursor-pointer text-sm text-fg-muted">
          本地规则草稿
        </summary>{" "}
        <Section
          title="正文候选"
          description={`仅根据已确认的${noun}起草一段正文，不代表完整技术方案。`}
          actions={
            review.status === "ready" && !currentCandidate ? (
              <Button
                variant="primary"
                icon={FileText}
                disabled={busy}
                onClick={() =>
                  mutation.mutate({ kind: "generate", token: review.basisKey })
                }
              >
                生成本地草稿
              </Button>
            ) : currentCandidate && !alreadyAdopted ? (
              <Button
                variant="primary"
                icon={Check}
                disabled={busy || review.status !== "ready"}
                onClick={() =>
                  mutation.mutate({
                    kind: "adopt",
                    token: currentCandidate.id,
                    expectedBodyId: adopted?.body.id ?? null,
                  })
                }
              >
                采用此候选
              </Button>
            ) : undefined
          }
        >
          {review.status === "outline_required" && (
            <p className="mb-2 text-fg-muted">请先确认当前一级目录。</p>
          )}
          {review.status === "fact_required" && (
            <p className="mb-2 text-fg-muted">
              {`请先在「项目事实」确认当前${noun}。`}
            </p>
          )}
          {review.status === "chapter_excluded" && (
            <p className="mb-2 text-fg-muted">本节已不在当前选章中。</p>
          )}
          {candidate ? (
            <div className="space-y-2">
              <Badge
                tone={
                  candidateNeedsReview
                    ? "stale"
                    : alreadyAdopted
                      ? "done"
                      : "neutral"
                }
              >
                {candidateNeedsReview
                  ? "旧候选待复核"
                  : alreadyAdopted
                    ? "此候选已采用"
                    : "候选尚未采用"}
              </Badge>
              <DraftText draft={candidate} />
            </div>
          ) : (
            <p className="text-fg-muted">本节尚无候选。</p>
          )}
        </Section>
      </details>{" "}
      {editing && (
        <SectionBodyEditor
          projectId={projectId}
          chapterId={chapterId}
          initial={editing}
          outdated={adoptedNeedsReview || adopted?.body.id !== editing.id}
          save={(request) =>
            window.projects.saveSectionBodyEdit(projectId, chapterId, request)
          }
          refresh={refresh}
          close={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}
