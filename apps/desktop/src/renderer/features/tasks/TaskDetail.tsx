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
import type { TaskRecord } from "../../queries/tasks";
import { useNavigation } from "../../stores/navigation";
import { notYet, TASK_STATUS_META } from "../shared/labels";

const LEVEL_CLASS = {
  info: "text-fg-subtle",
  warn: "text-stale-fg",
  error: "text-failed-fg",
} as const;

const LEVEL_LABEL = { info: "信息", warn: "警告", error: "错误" } as const;

export function TaskDetail({ task }: { task: TaskRecord }) {
  const navigate = useNavigation((state) => state.navigate);
  const status = TASK_STATUS_META[task.status];
  const unavailable = notYet("M1-09-05");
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
                navigate({ name: "workbench", projectId: task.projectId })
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
        </dl>
        <div className="flex flex-wrap gap-1.5">
          {task.status === "running" && (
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
            <Button size="sm" icon={RotateCcw} unavailable={unavailable}>
              重试
            </Button>
          )}
          {(task.status === "running" ||
            task.status === "queued" ||
            task.status === "paused") && (
            <Button
              size="sm"
              variant="ghost"
              icon={Ban}
              unavailable={unavailable}
            >
              取消
            </Button>
          )}
        </div>
      </div>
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
                {LEVEL_LABEL[entry.level]}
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
