import { Badge } from "../../components/Badge";
import { cn } from "../../lib/cn";
import { formatDateTime, formatDuration } from "../../lib/format";
import type { TaskRecord } from "../../queries/tasks";
import { TASK_STATUS_META } from "../shared/labels";

export function TaskTable({
  tasks,
  selectedId,
  onSelect,
}: {
  tasks: TaskRecord[];
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="min-h-0 overflow-auto rounded-lg border border-line bg-surface">
      <table className="w-full table-fixed border-collapse text-sm">
        <thead className="sticky top-0 bg-subtle text-xs text-fg-muted">
          <tr className="h-8 border-b border-line text-left">
            <th className="px-4 font-medium">任务</th>
            <th className="w-36 px-2 font-medium min-[1350px]:w-56">项目</th>
            <th className="w-20 px-2 font-medium">状态</th>
            <th className="w-24 px-2 font-medium min-[1350px]:w-36">进度</th>
            <th className="w-24 px-2 font-medium min-[1350px]:w-28">开始</th>
            <th className="w-18 px-4 text-right font-medium min-[1350px]:w-24">
              耗时
            </th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => {
            const status = TASK_STATUS_META[task.status];
            const selected = task.id === selectedId;
            return (
              <tr
                key={task.id}
                onClick={() => onSelect(task.id)}
                className={cn(
                  "h-12 border-b border-line last:border-b-0",
                  selected ? "bg-accent-soft" : "hover:bg-subtle",
                )}
              >
                <td className="px-4">
                  <button
                    type="button"
                    aria-pressed={selected}
                    className={cn(
                      "block max-w-full truncate text-left font-medium hover:text-accent-text",
                      selected ? "text-accent-text" : "text-fg",
                    )}
                  >
                    {task.name}
                  </button>
                  <div className="truncate text-xs text-fg-subtle">
                    {task.detail}
                  </div>
                </td>
                <td className="truncate px-2 text-xs text-fg-muted">
                  {task.projectName}
                </td>
                <td className="px-2">
                  <Badge tone={status.tone} dot>
                    {status.label}
                  </Badge>
                </td>
                <td className="px-2">
                  {task.progress !== undefined ? (
                    <span className="flex items-center gap-2">
                      <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className={cn(
                            "block h-full rounded-full",
                            task.status === "paused"
                              ? "bg-stale-fg"
                              : "bg-running-fg",
                          )}
                          style={{ width: `${task.progress * 100}%` }}
                        />
                      </span>
                      <span className="w-8 text-right text-xs text-fg-subtle tabular-nums">
                        {Math.round(task.progress * 100)}%
                      </span>
                    </span>
                  ) : (
                    <span className="text-xs text-fg-subtle">—</span>
                  )}
                </td>
                <td className="px-2 text-xs text-fg-muted tabular-nums">
                  {formatDateTime(task.startedAt)}
                </td>
                <td className="px-4 text-right text-xs whitespace-nowrap text-fg-muted tabular-nums">
                  {task.finishedAt
                    ? formatDuration(
                        Date.parse(task.finishedAt) -
                          Date.parse(task.startedAt),
                      )
                    : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {tasks.length === 0 && (
        <p className="py-10 text-center text-sm text-fg-subtle">
          没有符合条件的任务。
        </p>
      )}
    </div>
  );
}
