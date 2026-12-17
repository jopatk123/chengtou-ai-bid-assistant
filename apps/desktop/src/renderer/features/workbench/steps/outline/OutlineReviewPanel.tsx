import type {
  RunOutlineReviewAiRequest,
  SaveOutlineReviewDispositionRequest,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { outlineReviewOptions } from "../../../../queries/outlineReview";
import {
  outlineReviewAiOptions,
  outlineReviewAiProblems,
  outlineReviewAiRunMessage,
} from "../../../../queries/outlineReviewAi";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { OutlineReviewIssues } from "./OutlineReviewList";

/**
 * 目录审核（FR-OUT-08）：程序检查层级、叶子数和评分覆盖，AI 检查近义重复与专业结构；
 * 意见逐条由用户处理，任何检查都不自动修改目录。
 */
export function OutlineReviewPanel({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const options = outlineReviewOptions(projectId);
  const query = useQuery(options);
  const aiOptions = outlineReviewAiOptions(projectId);
  const ai = useQuery({
    ...aiOptions,
    refetchInterval: (state) =>
      state.state.data?.latest?.status === "running" ? 500 : false,
  });
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const [confirmation, setConfirmation] = useState<{
    request: RunOutlineReviewAiRequest;
    model: string;
    baseUrl: string;
  } | null>(null);
  const save = useMutation({
    mutationFn: (request: SaveOutlineReviewDispositionRequest) =>
      window.projects.saveOutlineReviewDisposition(projectId, request),
    onSuccess: (state) => client.setQueryData(options.queryKey, state),
    onError: () => void query.refetch(),
  });
  const run = useMutation({
    mutationFn: (request: RunOutlineReviewAiRequest) =>
      window.projects.runOutlineReviewAi(projectId, request),
    onSuccess(result) {
      if (result.status === "settings_changed")
        void client.invalidateQueries({ queryKey: textModelSettingsKey });
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: aiOptions.queryKey }),
        client.invalidateQueries({ queryKey: options.queryKey }),
        client.invalidateQueries({ queryKey: ["tasks"] }),
      ]),
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      window.projects.cancelOutlineReviewAi(projectId, id),
    onSettled: () => client.invalidateQueries({ queryKey: aiOptions.queryKey }),
  });

  const tree = useQuery({
    queryKey: ["writing-outline", projectId],
    queryFn: () => window.projects.readWritingOutline(projectId),
  });
  const review = query.data;
  const aiState = ai.data;
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const latest = aiState?.latest;
  const runningId = run.isPending
    ? run.variables?.runId
    : latest?.status === "running"
      ? latest.id
      : undefined;
  const open = review?.issues.filter(
    ({ disposition }) => disposition === "open",
  ).length;
  const requestProblem =
    run.data && run.data.status !== "stored"
      ? outlineReviewAiProblems[run.data.status]
      : undefined;
  const ready = review?.status === "ready" && !!aiState?.basisKey;

  function openConfirmation() {
    if (!config || !aiState?.basisKey) return;
    setConfirmation({
      request: {
        runId: crypto.randomUUID(),
        reviewKey: aiState.basisKey,
        settingsRevision: config.revision,
      },
      model: config.model.model,
      baseUrl: config.model.baseUrl,
    });
  }

  return (
    <Section
      title="目录审核"
      description="程序检查层级、叶子数和评分覆盖；AI 检查近义重复与专业结构。意见不会自动修改目录。"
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
          <Button
            size="sm"
            variant="primary"
            icon={Sparkles}
            disabled={!ready || !config || settings.isFetching || !!runningId}
            onClick={openConfirmation}
          >
            {aiState?.findings === "current"
              ? "重新运行 AI 检查"
              : "运行 AI 检查"}
          </Button>
          {runningId && (
            <Button
              size="sm"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(runningId)}
            >
              取消 AI 检查
            </Button>
          )}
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
        <p>目录依据已变化，请重新确认整份目录。</p>
      ) : (
        <OutlineReviewIssues
          titles={
            new Map(tree.data?.map((n) => [n.id, n.number + " " + n.title]))
          }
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
      <div className="mt-3 space-y-1 text-sm text-fg-muted">
        {review?.status === "ready" && !config && !settings.isPending && (
          <p>请先在设置中保存文本模型，才能运行 AI 检查。</p>
        )}
        {review?.status === "ready" && aiState?.findings === "none" && (
          <p>尚未运行 AI 检查，当前只有程序检查意见。</p>
        )}
        {aiState?.findings === "stale" && (
          <p className="text-stale-fg">
            目录或评分覆盖已变化，之前的 AI 意见不再适用，请重新运行 AI 检查。
          </p>
        )}
        {aiState?.findings === "current" && aiState.reviewedAt && (
          <p>
            {formatDateTime(aiState.reviewedAt)} 由 {aiState.model} 完成 AI
            检查。
          </p>
        )}
        {runningId && <p role="status">正在运行 AI 检查…</p>}
        {!runningId && latest && latest.status !== "completed" && (
          <p role="status">{outlineReviewAiRunMessage(latest)}</p>
        )}
        {requestProblem && (
          <p role="alert" className="text-failed-fg">
            {requestProblem}
          </p>
        )}
        {(run.isError || ai.isError) && (
          <p role="alert" className="text-failed-fg">
            暂时无法读取或执行 AI 检查，请重试。
          </p>
        )}
      </div>
      {save.isError && (
        <p role="alert" className="mt-3 text-stale-fg">
          {save.error instanceof Error
            ? save.error.message
            : "处理记录未保存，请重新审核。"}
        </p>
      )}
      <Dialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmation(null);
        }}
        title="发送目录并运行 AI 检查"
        description="将当前目录树、评分覆盖和程序检查意见发送到已配置的模型服务。"
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !confirmation ||
                confirmation.request.reviewKey !== aiState?.basisKey ||
                confirmation.request.settingsRevision !== config?.revision
              }
              onClick={() => {
                if (!confirmation) return;
                run.mutate(confirmation.request);
                setConfirmation(null);
              }}
            >
              发送并检查
            </Button>
          </>
        }
      >
        {confirmation && (
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="font-medium">服务地址</dt>
              <dd className="break-all text-fg-muted">
                {confirmation.baseUrl}
              </dd>
            </div>
            <div>
              <dt className="font-medium">模型</dt>
              <dd className="break-all text-fg-muted">{confirmation.model}</dd>
            </div>
          </dl>
        )}
      </Dialog>
    </Section>
  );
}
