import type { SaveOutlineReviewDispositionRequest } from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { outlineReviewOptions } from "../../../../queries/outlineReview";
import { OutlineReviewIssues } from "./OutlineReviewList";

/** 目录审核（FR-OUT-08）：程序检查层级、叶子数和评分覆盖，意见逐条由用户处理。 */
export function OutlineReviewPanel({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const options = outlineReviewOptions(projectId);
  const query = useQuery(options);
  const save = useMutation({
    mutationFn: (request: SaveOutlineReviewDispositionRequest) =>
      window.projects.saveOutlineReviewDisposition(projectId, request),
    onSuccess: (state) => client.setQueryData(options.queryKey, state),
    onError: () => void query.refetch(),
  });
  const review = query.data;
  const open = review?.issues.filter(
    ({ disposition }) => disposition === "open",
  ).length;

  return (
    <Section
      title="目录审核"
      description="程序检查层级、叶子数和评分覆盖；意见不会自动修改目录。"
      actions={
        <div className="flex items-center gap-2">
          {review?.status === "ready" && (
            <Badge tone={open ? "stale" : "done"}>{open} 条待处理</Badge>
          )}
          <Button
            size="sm"
            disabled={query.isFetching || save.isPending}
            onClick={() => void query.refetch()}
          >
            重新审核
          </Button>
        </div>
      }
    >
      {query.isError ? (
        <p role="alert">无法读取审核意见，请重试。</p>
      ) : !review ? (
        <p role="status">正在审核…</p>
      ) : review.status === "outline_required" ? (
        <p>请先确认当前一级目录。</p>
      ) : review.status === "stale" ? (
        <p>目录或子目录依据已变化，请重新确认并保存子目录后再审核。</p>
      ) : (
        <OutlineReviewIssues
          issues={review.issues}
          pending={save.isPending}
          onAdopt={(issue) =>
            save.mutate({ issueId: issue.id, disposition: "adopted" })
          }
          onIgnore={(issue, reason) =>
            save.mutate({ issueId: issue.id, disposition: "ignored", reason })
          }
          onReopen={(issue) =>
            save.mutate({ issueId: issue.id, disposition: "open" })
          }
        />
      )}
      {save.isError && (
        <p role="alert" className="mt-3 text-stale-fg">
          {save.error instanceof Error
            ? save.error.message
            : "处理记录未保存，请重新审核。"}
        </p>
      )}
    </Section>
  );
}
