import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Pause,
  Play,
  RotateCcw,
  SquareArrowOutUpRight,
} from "lucide-react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { PanelHeader } from "../../components/Panel";
import { cn } from "../../lib/cn";
import { formatTime } from "../../lib/format";
import {
  runSectionBatchAction,
  sectionBatchActionMessages,
  type SectionBatchAction,
} from "../../queries/sectionBatch";
import type { TaskRecord } from "../../queries/tasks";
import { useNavigation } from "../../stores/navigation";
import { BatchItemList } from "../shared/BatchItemList";
import { notYet, TASK_STATUS_META } from "../shared/labels";
import { TASK_LOG_LEVEL_LABEL } from "./taskLog";

const LEVEL_CLASS = {
  info: "text-fg-subtle",
  warn: "text-stale-fg",
  error: "text-failed-fg",
} as const;

export function TaskDetail({ task }: { task: TaskRecord }) {
  const navigate = useNavigation((state) => state.navigate);
  const status = TASK_STATUS_META[task.status];
  const unavailable = notYet("M1-09-05");
  const client = useQueryClient();
  const model = task.modelTask;
  const length = task.lengthTask;
  const batch = task.batchTask;
  const review = task.reviewTask;
  const draft = task.draftTask;
  const consistency = task.consistencyTask;
  const conflict = task.conflictTask;
  const image = task.imageTask;
  const run =
    model ?? length ?? review ?? draft ?? consistency ?? conflict ?? image;
  const cancel = useMutation({
    mutationFn: async () =>
      model
        ? window.projects.cancelSectionModel(
            task.projectId,
            model.chapterId,
            model.id,
          )
        : length
          ? window.projects.cancelLengthAdjust(
              task.projectId,
              length.chapterId,
              length.id,
            )
          : review
            ? window.projects.cancelOutlineReviewAi(task.projectId, review.id)
            : draft
              ? window.projects.cancelFactDraft(task.projectId, draft.id)
              : consistency
                ? window.projects.cancelConsistencyModel(
                    task.projectId,
                    consistency.id,
                  )
                : conflict
                  ? window.projects.cancelConflictDetection(
                      task.projectId,
                      conflict.id,
                    )
                  : image
                    ? window.projects.cancelAssetImage(task.projectId, image.id)
                    : false,
    onSettled: () => client.invalidateQueries({ queryKey: ["tasks"] }),
  });
  const act = useMutation({
    mutationFn: (action: SectionBatchAction) =>
      runSectionBatchAction(task.projectId, action),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["tasks"] }),
        client.invalidateQueries({
          queryKey: ["section-batch", task.projectId],
        }),
      ]),
  });
  const batchState = useQuery({
    queryKey: ["section-batch", task.projectId, batch?.id],
    queryFn: () =>
      batch
        ? window.projects.readSectionBatch(task.projectId, batch.id)
        : Promise.resolve(null),
    enabled: !!batch,
    refetchOnMount: "always",
    refetchInterval: (query) => {
      // 暂停时在途请求仍会结束，状态要继续刷新。
      const current = query.state.data?.status;
      return current === "running" || current === "paused" ? 1000 : false;
    },
  });
  const openProject = (chapterId?: string) =>
    navigate({
      name: "workbench",
      projectId: task.projectId,
      step:
        model || length || batch || consistency || image
          ? "writing"
          : review
            ? "outline"
            : draft
              ? "facts"
              : conflict
                ? "import"
                : undefined,
      chapterId,
    });
  const batchProblem =
    act.data && act.data.status !== "ok"
      ? sectionBatchActionMessages[act.data.status]
      : act.isError
        ? "批量操作未完成，请刷新后重试。"
        : undefined;
  return (
    <aside className="flex w-96 shrink-0 flex-col overflow-hidden rounded-lg border border-line bg-surface">
      <PanelHeader title="任务详情" />
      <div className="space-y-3 border-b border-line p-4">
        <div className="flex items-start gap-2">
          <h3 className="min-w-0 flex-1 text-md font-semibold text-fg">
            {task.name}
          </h3>
          <Badge tone={status.tone} dot>
            {status.label}
          </Badge>
        </div>
        <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-fg-subtle">项目</dt>
          <dd className="min-w-0">
            <button
              type="button"
              onClick={() =>
                openProject(
                  model?.chapterId ??
                    length?.chapterId ??
                    image?.nodeId ??
                    undefined,
                )
              }
              className="flex max-w-full items-center gap-1 text-left text-fg hover:text-accent-text"
            >
              <span className="truncate">{task.projectName}</span>
              <SquareArrowOutUpRight className="size-3 shrink-0" />
            </button>
          </dd>
          <dt className="text-fg-subtle">当前阶段</dt>
          <dd className="text-fg">{task.stage ?? "—"}</dd>
          <dt className="text-fg-subtle">当前对象</dt>
          <dd className="text-fg-muted">{task.detail}</dd>
          <dt className="text-fg-subtle">AI 调用</dt>
          <dd className="text-fg tabular-nums">{task.aiCalls} 次</dd>
          {run && run.elapsedMs !== undefined && (
            <>
              <dt className="text-fg-subtle">耗时</dt>
              <dd className="text-fg tabular-nums">
                {run.elapsedMs.toLocaleString()} 毫秒
              </dd>
            </>
          )}
          {run &&
            run.inputTokens !== undefined &&
            run.outputTokens !== undefined && (
              <>
                <dt className="text-fg-subtle">模型用量</dt>
                <dd className="text-fg tabular-nums">
                  输入 {run.inputTokens.toLocaleString()}，输出{" "}
                  {run.outputTokens.toLocaleString()} tokens
                </dd>
              </>
            )}
        </dl>
        <div className="flex flex-wrap gap-1.5">
          {batch ? (
            <>
              {batch.status === "running" && (
                <Button
                  size="sm"
                  icon={Pause}
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({ kind: "pause", batchId: batch.id })
                  }
                >
                  暂停
                </Button>
              )}
              {(batch.status === "paused" ||
                batch.status === "interrupted") && (
                <Button
                  size="sm"
                  icon={Play}
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({ kind: "resume", batchId: batch.id })
                  }
                >
                  继续
                </Button>
              )}
              {(batch.status === "running" ||
                batch.status === "paused" ||
                batch.status === "interrupted") && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Ban}
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({ kind: "cancel", batchId: batch.id })
                  }
                >
                  取消
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                icon={SquareArrowOutUpRight}
                onClick={() => openProject()}
              >
                返回写作台
              </Button>
            </>
          ) : (
            <>
              {task.status === "running" && !run && (
                <Button size="sm" icon={Pause} unavailable={unavailable}>
                  暂停
                </Button>
              )}
              {task.status === "paused" && (
                <Button size="sm" icon={Play} unavailable={unavailable}>
                  继续
                </Button>
              )}
              {task.status === "failed" && (
                <Button
                  size="sm"
                  icon={RotateCcw}
                  unavailable={run ? undefined : unavailable}
                  onClick={() =>
                    openProject(
                      model?.chapterId ??
                        length?.chapterId ??
                        image?.nodeId ??
                        undefined,
                    )
                  }
                >
                  {model || length || consistency || image
                    ? "返回写作台"
                    : review
                      ? "返回目录审核"
                      : draft
                        ? "返回事实步骤"
                        : conflict
                          ? "返回导入步骤"
                          : "重试"}
                </Button>
              )}
              {(task.status === "running" ||
                task.status === "queued" ||
                task.status === "paused") && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Ban}
                  disabled={cancel.isPending}
                  unavailable={run ? undefined : unavailable}
                  onClick={() => cancel.mutate()}
                >
                  取消
                </Button>
              )}
            </>
          )}
        </div>
        {cancel.isError && (
          <p role="alert" className="text-sm text-failed-fg">
            取消失败。请刷新任务状态后重试。
          </p>
        )}
        {batchProblem && (
          <p role="alert" className="text-sm text-failed-fg">
            {batchProblem}
          </p>
        )}
      </div>
      {batch && (
        <div className="border-b border-line px-4 py-3">
          <h4 className="pb-1.5 text-xs font-semibold text-fg-muted">小节</h4>
          {batchState.isError ? (
            <p role="alert" className="text-sm text-failed-fg">
              暂时无法读取批量小节状态。
            </p>
          ) : batchState.isPending ? (
            <p role="status" className="text-sm text-fg-muted">
              正在读取批量小节状态…
            </p>
          ) : batchState.data ? (
            <div className="max-h-64 overflow-auto">
              <BatchItemList
                items={batchState.data.items}
                busy={act.isPending}
                onRetry={(item) =>
                  act.mutate({
                    kind: "retry",
                    batchId: batch.id,
                    chapterId: item.chapterId,
                  })
                }
                onOpen={(item) => openProject(item.chapterId)}
              />
            </div>
          ) : (
            <p className="text-sm text-fg-muted">该批量记录已不存在。</p>
          )}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">
        <h4 className="px-4 pt-3 pb-1.5 text-xs font-semibold text-fg-muted">
          日志
        </h4>
        <ol className="selectable min-h-0 flex-1 space-y-2 overflow-auto px-4 pb-4 font-mono text-xs">
          {task.logs.map((entry, index) => (
            <li key={index} className="flex gap-2">
              <span className="shrink-0 text-fg-subtle tabular-nums">
                {formatTime(entry.at)}
              </span>
              <span className={cn("shrink-0", LEVEL_CLASS[entry.level])}>
                {TASK_LOG_LEVEL_LABEL[entry.level]}
              </span>
              <span
                className={cn(
                  "min-w-0 font-sans",
                  entry.level === "error" ? "text-failed-fg" : "text-fg",
                )}
              >
                {entry.message}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </aside>
  );
}
