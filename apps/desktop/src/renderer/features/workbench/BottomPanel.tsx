import type { StepKey } from "@chengtou/contracts";
import { ChevronDown, ChevronUp, Pause, RotateCcw, X } from "lucide-react";
import { Badge } from "../../components/Badge";
import { Button, IconButton } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { Tab, Tabs, TabsContent, TabsList } from "../../components/Tabs";
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatTime,
} from "../../lib/format";
import type { AiCallItem, TaskItem, TodoItem } from "../../queries/viewModels";
import { useWorkbenchUi, type BottomTab } from "../../stores/workbench";
import {
  NOT_AVAILABLE,
  STEP_META,
  TASK_STATUS_META,
  TODO_KIND_META,
} from "../shared/labels";

type BottomPanelProps = {
  tasks: TaskItem[];
  todos: TodoItem[];
  aiCalls: AiCallItem[];
  collapsed: boolean;
  onToggle: () => void;
  onLocate: (step: StepKey, nodeId?: string) => void;
};

export function BottomPanel({
  tasks,
  todos,
  aiCalls,
  collapsed,
  onToggle,
  onLocate,
}: BottomPanelProps) {
  const tab = useWorkbenchUi((state) => state.bottomTab);
  const setTab = useWorkbenchUi((state) => state.setBottomTab);
  const running = tasks.filter(
    (task) => task.status === "running" || task.status === "queued",
  ).length;
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        setTab(value as BottomTab);
        if (collapsed) onToggle();
      }}
      className="flex h-full flex-col bg-surface"
    >
      <div className="flex items-center border-b border-line bg-subtle pr-2">
        <TabsList className="flex-1 border-b-0">
          <Tab value="tasks" count={running}>
            任务
          </Tab>
          <Tab value="todos" count={todos.length} countTone="attention">
            待办
          </Tab>
          <Tab value="aiCalls" count={aiCalls.length}>
            AI 调用
          </Tab>
        </TabsList>
        <IconButton
          size="sm"
          icon={collapsed ? ChevronUp : ChevronDown}
          label={collapsed ? "展开底部面板" : "收起底部面板"}
          onClick={onToggle}
        />
      </div>
      <TabsContent value="tasks" className="min-h-0 flex-1 overflow-auto">
        <TaskList tasks={tasks} />
      </TabsContent>
      <TabsContent value="todos" className="min-h-0 flex-1 overflow-auto">
        <TodoList todos={todos} onLocate={onLocate} />
      </TabsContent>
      <TabsContent value="aiCalls" className="min-h-0 flex-1 overflow-auto">
        <AiCallTable calls={aiCalls} />
      </TabsContent>
    </Tabs>
  );
}

function TaskList({ tasks }: { tasks: TaskItem[] }) {
  if (!tasks.length)
    return <EmptyState title="暂无后台任务" className="py-6" />;
  return (
    <ul className="divide-y divide-line">
      {tasks.map((task) => {
        const meta = TASK_STATUS_META[task.status];
        return (
          <li
            key={task.id}
            className="flex h-10 items-center gap-3 px-3 text-sm"
          >
            <Badge tone={meta.tone} dot className="w-16 justify-center">
              {meta.label}
            </Badge>
            <span className="w-64 shrink-0 truncate font-medium text-fg">
              {task.name}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs text-fg-subtle">
              {task.detail}
            </span>
            {task.progress !== undefined && (
              <div className="flex w-36 items-center gap-2">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-running-fg"
                    style={{ width: `${task.progress * 100}%` }}
                  />
                </div>
                <span className="w-8 text-right text-2xs text-fg-subtle tabular-nums">
                  {Math.round(task.progress * 100)}%
                </span>
              </div>
            )}
            <span className="w-24 text-right text-2xs text-fg-subtle tabular-nums">
              {formatDateTime(task.startedAt)}
            </span>
            <div className="flex w-14 justify-end">
              {task.status === "running" && (
                <IconButton
                  size="sm"
                  icon={Pause}
                  label="暂停"
                  unavailable={NOT_AVAILABLE}
                />
              )}
              {task.status === "failed" && (
                <IconButton
                  size="sm"
                  icon={RotateCcw}
                  label="重试"
                  unavailable={NOT_AVAILABLE}
                />
              )}
              {(task.status === "running" || task.status === "queued") && (
                <IconButton
                  size="sm"
                  icon={X}
                  label="取消"
                  unavailable={NOT_AVAILABLE}
                />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function TodoList({
  todos,
  onLocate,
}: {
  todos: TodoItem[];
  onLocate: (step: StepKey, nodeId?: string) => void;
}) {
  if (!todos.length)
    return <EmptyState title="没有待办事项" className="py-6" />;
  return (
    <ul className="divide-y divide-line">
      {todos.map((todo) => {
        const meta = TODO_KIND_META[todo.kind];
        return (
          <li
            key={todo.id}
            className="flex h-10 items-center gap-3 px-3 text-sm"
          >
            <Badge tone={meta.tone} className="w-16 justify-center">
              {meta.label}
            </Badge>
            <span className="min-w-0 flex-1 truncate text-fg">
              {todo.title}
            </span>
            <span className="w-36 truncate text-xs text-fg-subtle">
              {todo.origin}
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onLocate(todo.step, todo.nodeId)}
            >
              定位到「{STEP_META[todo.step].short}」
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function AiCallTable({ calls }: { calls: AiCallItem[] }) {
  if (!calls.length)
    return <EmptyState title="暂无 AI 调用记录" className="py-6" />;
  return (
    <table className="w-full table-fixed border-collapse text-left text-sm">
      <thead className="sticky top-0 bg-surface text-xs text-fg-subtle">
        <tr className="h-8 border-b border-line">
          <th className="w-20 px-3 font-medium">时间</th>
          <th className="px-3 font-medium">任务</th>
          <th className="w-48 px-3 font-medium">模型</th>
          <th className="w-24 px-3 text-right font-medium">输入 token</th>
          <th className="w-24 px-3 text-right font-medium">输出 token</th>
          <th className="w-24 px-3 text-right font-medium">耗时</th>
          <th className="w-20 px-3 font-medium">结果</th>
        </tr>
      </thead>
      <tbody>
        {calls.map((call) => (
          <tr
            key={call.id}
            className="h-9 border-b border-line last:border-b-0 hover:bg-subtle"
          >
            <td className="px-3 text-xs text-fg-subtle tabular-nums">
              {formatTime(call.at)}
            </td>
            <td className="truncate px-3 text-fg">{call.taskName}</td>
            <td className="truncate px-3 font-mono text-xs text-fg-muted">
              {call.model}
            </td>
            <td className="px-3 text-right tabular-nums">
              {call.inputTokens === undefined
                ? "—"
                : formatNumber(call.inputTokens)}
            </td>
            <td className="px-3 text-right tabular-nums">
              {call.outputTokens === undefined
                ? "—"
                : formatNumber(call.outputTokens)}
            </td>
            <td className="px-3 text-right text-fg-muted tabular-nums">
              {formatDuration(call.durationMs)}
            </td>
            <td className="px-3">
              <Badge
                tone={call.ok ? "done" : call.label ? "neutral" : "failed"}
              >
                {call.label ?? (call.ok ? "成功" : "失败")}
              </Badge>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
