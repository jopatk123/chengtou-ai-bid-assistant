import { SectionPreview } from "./SectionPreview";
import type { OutlineSelectionReview } from "@chengtou/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Notice } from "../../../../components/Notice";
import { formatDateTime } from "../../../../lib/format";
import {
  refreshOutlineSelection,
  type useOutlineSelection,
} from "../../../../queries/outlineSelection";
import type { ScoreItem } from "../../../../queries/viewModels";

type SelectionQuery = ReturnType<typeof useOutlineSelection>;

export function OutlineConfirmationNotice({
  selection,
}: {
  selection: SelectionQuery;
}) {
  if (selection.isError)
    return (
      <Notice tone="failed" icon={TriangleAlert} title="无法读取目录确认状态">
        <Button size="sm" onClick={() => void selection.refetch()}>
          重新读取
        </Button>
      </Notice>
    );
  const confirmed = selection.data?.confirmation;
  if (selection.data?.needsReview && confirmed)
    return (
      <Notice tone="stale" icon={TriangleAlert} title="已确认的一级目录待复核">
        上次确认于 {formatDateTime(confirmed.confirmedAt)}
        。投标范围、解析、选章或评分映射已变化，旧快照已保留，不作为当前目录。
      </Notice>
    );
  if (confirmed)
    return (
      <Notice tone="neutral" icon={CheckCircle2} title="一级目录已确认">
        已锁定 {confirmed.snapshot.chapters.length} 章及对应评分结论，确认于{" "}
        {formatDateTime(confirmed.confirmedAt)}。
      </Notice>
    );
  return null;
}

export function OutlineConfirmAction({
  projectId,
  selection,
  scores,
  hasPendingEdit,
}: {
  projectId: string;
  selection: SelectionQuery;
  scores: ScoreItem[];
  hasPendingEdit: boolean;
}) {
  const [reviewing, setReviewing] = useState<OutlineSelectionReview | null>(
    null,
  );
  const client = useQueryClient();
  const confirmation = useMutation({
    mutationFn: (reviewKey: string) =>
      window.projects.confirmOutlineSelection(projectId, reviewKey),
    onSuccess: async () => {
      await refreshOutlineSelection(client, projectId);
      setReviewing(null);
    },
    onError: () => refreshOutlineSelection(client, projectId),
  });
  const review = selection.data?.review;
  const isCurrent =
    !!selection.data?.confirmation && !selection.data.needsReview;
  const blocking = review?.blockingScoreIds.length ?? 0;
  const disabledReason = selection.isError
    ? "无法读取确认预览，请重试读取。"
    : hasPendingEdit
      ? "请先完成当前选章的保存或复核。"
      : selection.isFetching
        ? "正在检查已保存的目录。"
        : !review?.chapters.length
          ? "请先保存至少一个一级章节。"
          : isCurrent
            ? "当前选章和评分结论已确认。"
            : blocking
              ? `仍有 ${blocking} 项技术评分未覆盖，请先处理。`
              : undefined;
  const updated = reviewing?.reviewKey !== review?.reviewKey;
  const chapterTitles = new Map(
    reviewing?.chapters.map((chapter) => [chapter.id, chapter.title]),
  );
  const scoreNames = new Map(scores.map((item) => [item.id, item.name]));

  return (
    <>
      <Button
        variant="primary"
        icon={CheckCircle2}
        unavailable={disabledReason}
        onClick={() => {
          if (!review || disabledReason) return;
          confirmation.reset();
          setReviewing(review);
        }}
      >
        {isCurrent ? "一级目录已确认" : "确认一级目录"}
      </Button>
      {reviewing && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !confirmation.isPending) setReviewing(null);
          }}
          title="核对并确认一级目录"
          description={`投标范围 V${reviewing.scopeVersion}。这里只显示已保存的选章和评分映射，未保存的编辑不会纳入确认。`}
          footer={
            <>
              <Button
                onClick={() => setReviewing(null)}
                disabled={confirmation.isPending}
              >
                返回编辑
              </Button>
              <Button
                variant="primary"
                disabled={
                  confirmation.isPending ||
                  selection.isFetching ||
                  selection.isError ||
                  updated
                }
                onClick={() => confirmation.mutate(reviewing.reviewKey)}
              >
                {confirmation.isPending ? "正在确认…" : "确认并锁定"}
              </Button>
            </>
          }
        >
          <div className="space-y-4 text-sm">
            {(updated || confirmation.isError) && (
              <p
                role="alert"
                className="rounded-md bg-stale-soft p-3 text-stale-fg"
              >
                {updated
                  ? "选章或评分结论已变化，请返回后重新核对。"
                  : "无法确认目录，请返回后重试。"}
              </p>
            )}
            <section aria-label="本次拟导出章节">
              <h3 className="font-semibold text-fg">
                拟导出 {reviewing.chapters.length} 章
              </h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-fg-muted">
                {reviewing.chapters.map((chapter, i) => (
                  <li key={chapter.id}>
                    {chapter.title}
                    {chapter.contentMode === "ai" &&
                      chapter.targetWords &&
                      " · " + chapter.targetWords + " 字"}
                    {chapter.contentMode === "ai" &&
                      chapter.sections &&
                      !selection.data?.confirmation && (
                        <SectionPreview
                          nodes={chapter.sections}
                          number={String(i + 1)}
                          scores={scores}
                        />
                      )}
                  </li>
                ))}
              </ol>
            </section>
            <section aria-label="技术评分覆盖结论">
              <h3 className="font-semibold text-fg">技术评分覆盖</h3>
              {reviewing.coverage.length === 0 ? (
                <p className="mt-2 text-fg-muted">
                  当前确认结果没有可映射的技术评分项。
                </p>
              ) : (
                <dl className="mt-2 divide-y divide-line rounded-md border border-line">
                  {reviewing.coverage.map(({ scoreId, decision }) => (
                    <div key={scoreId} className="grid gap-1 px-3 py-2">
                      <dt className="font-medium text-fg">
                        {scoreNames.get(scoreId) ?? scoreId}
                      </dt>
                      <dd className="text-fg-muted">
                        {decision?.kind === "chapter"
                          ? chapterTitles.get(decision.chapterId)
                          : decision?.kind === "not_applicable"
                            ? `不适用：${decision.reason}`
                            : "未映射"}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          </div>
        </Dialog>
      )}
    </>
  );
}
