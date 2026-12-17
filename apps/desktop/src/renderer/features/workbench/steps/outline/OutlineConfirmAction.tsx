import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, TriangleAlert } from "lucide-react";

import { Button } from "../../../../components/Button";

import { Notice } from "../../../../components/Notice";
import { formatDateTime } from "../../../../lib/format";
import {
  refreshOutlineSelection,
  type useOutlineSelection,
} from "../../../../queries/outlineSelection";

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
  if (
    (selection.data?.needsReview || selection.data?.workspace?.staleSections) &&
    confirmed
  )
    return (
      <Notice tone="stale" icon={TriangleAlert} title="目录有改动，确认后生效">
        上次确认于 {formatDateTime(confirmed.confirmedAt)}
        。投标范围、解析、选章或评分映射已变化，旧快照已保留，不作为当前目录。
      </Notice>
    );
  if (confirmed)
    return (
      <Notice tone="neutral" icon={CheckCircle2} title="目录已确认">
        共 {confirmed.snapshot.chapters.length} 章及对应评分结论，确认于{" "}
        {formatDateTime(confirmed.confirmedAt)}。
      </Notice>
    );
  return null;
}

export function OutlineConfirmAction({
  projectId,
  selection,
  hasPendingEdit,
  onContinue,
}: {
  projectId: string;
  selection: SelectionQuery;
  hasPendingEdit: boolean;
  onContinue: () => void;
}) {
  const client = useQueryClient();
  const state = selection.data;
  const review = state?.review;
  const work = state?.workspace;
  const current =
    !!state?.confirmation && !state.needsReview && !work?.staleSections;
  const confirmation = useMutation({
    mutationFn: async () => {
      if (!review || !work) throw new Error("请重新读取目录");
      await window.projects.confirmOutlineSelection(
        projectId,
        review.reviewKey,
        work.key,
      );
    },
    onSettled: () => refreshOutlineSelection(client, projectId),
  });
  const reason = selection.isError
    ? "无法读取目录"
    : hasPendingEdit
      ? "请先完成草稿或评分的保存"
      : selection.isFetching || confirmation.isPending
        ? "正在检查目录"
        : !review?.chapters.length
          ? "请先生成或选择章节"
          : review.blockingScoreIds.length
            ? "请先处理未关联的评分"
            : undefined;
  return (
    <>
      {confirmation.isError && (
        <span role="alert" className="text-xs text-failed-fg">
          确认失败，请重新核对目录。
        </span>
      )}
      <Button
        variant="primary"
        icon={CheckCircle2}
        unavailable={reason}
        onClick={() => (current ? onContinue() : confirmation.mutate())}
      >
        {current
          ? "继续下一步"
          : confirmation.isPending
            ? "正在确认…"
            : "确认目录"}
      </Button>
    </>
  );
}
