import { Eraser, FileDown, ListChecks } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { SectionBatchItem } from "@chengtou/contracts";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { EmptyState } from "../../components/EmptyState";
import { SearchInput } from "../../components/Input";
import { Segmented } from "../../components/Tabs";
import { useDismissFinishedTasks, useTaskCenter } from "../../queries/tasks";
import type { TaskRecord } from "../../queries/tasks";
import type { TaskStatus } from "../../queries/viewModels";
import { TASK_STATUS_META } from "../shared/labels";
import { PageHeader } from "../shared/PageHeader";
import { TaskDetail } from "./TaskDetail";
import { TaskTable } from "./TaskTable";
import { buildTaskLogText } from "./taskLog";

type Filter = "all" | TaskStatus;

const FILTERS: Filter[] = [
  "all",
  "running",
  "queued",
  "paused",
  "failed",
  "succeeded",
  "cancelled",
];

export function TaskCenterPage() {
  const { data: tasks = [], isPending, isError, refetch } = useTaskCenter();
  const dismiss = useDismissFinishedTasks();
  const exportLogs = useMutation({
    mutationFn: async (listed: TaskRecord[]) => {
      const batchItems = new Map<string, SectionBatchItem[]>();
      for (const task of listed) {
        if (!task.batchTask) continue;
        try {
          const state = await window.projects.readSectionBatch(
            task.projectId,
            task.batchTask.id,
          );
          if (state) batchItems.set(task.id, state.items);
        } catch {
          // 明细读不到时照常导出其余日志，文本里注明未包含小节状态。
        }
      }
      return {
        ...(await window.projects.exportTaskLogs(
          buildTaskLogText({
            tasks: listed,
            batchItems,
            exportedAt: new Date().toISOString(),
          }),
        )),
        count: listed.length,
      };
    },
  });
  const [filter, setFilter] = useState<Filter>("all");
  const [keyword, setKeyword] = useState("");
  const [selectedId, setSelectedId] = useState<string>();
  const [confirming, setConfirming] = useState(false);

  const visible = useMemo(() => {
    const text = keyword.trim();
    return tasks.filter(
      (task) =>
        (filter === "all" || task.status === filter) &&
        (!text || task.name.includes(text) || task.projectName.includes(text)),
    );
  }, [tasks, filter, keyword]);
  const selected = visible.find((task) => task.id === selectedId) ?? visible[0];
  const count = (status: Filter) =>
    status === "all"
      ? tasks.length
      : tasks.filter((task) => task.status === status).length;

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="任务中心"
        description="查看项目任务的进展和历史。中断的模型请求可回到工作台重新核对后发起。"
        actions={
          <>
            <Button
              icon={FileDown}
              disabled={visible.length === 0 || exportLogs.isPending}
              onClick={() => {
                exportLogs.reset();
                exportLogs.mutate(visible);
              }}
            >
              导出日志
            </Button>
            <Button
              icon={Eraser}
              disabled={dismiss.isPending}
              onClick={() => setConfirming(true)}
            >
              清理已完成记录
            </Button>
          </>
        }
      />
      {exportLogs.data?.status === "saved" && (
        <p role="status" className="px-5 text-sm text-fg-muted">
          {`已导出 ${exportLogs.data.count} 条任务的日志：${exportLogs.data.path}`}
        </p>
      )}
      {exportLogs.data?.status === "cancelled" && (
        <p role="status" className="px-5 text-sm text-fg-muted">
          已取消导出，未写入文件。
        </p>
      )}
      {exportLogs.isError && (
        <p role="alert" className="px-5 text-sm text-failed-fg">
          导出未完成，请重试。
        </p>
      )}
      {dismiss.data && (
        <p role="status" className="px-5 text-sm text-fg-muted">
          {`已清理 ${dismiss.data.dismissed} 条成功记录。`}
          {dismiss.data.skipped > 0 &&
            `另有 ${dismiss.data.skipped} 个项目未能清理。`}
        </p>
      )}
      {dismiss.isError && (
        <p role="alert" className="px-5 text-sm text-failed-fg">
          清理未完成，请重试。
        </p>
      )}
      {isError ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={ListChecks}
            title="无法读取任务记录"
            actions={<Button onClick={() => void refetch()}>重试读取</Button>}
          />
        </div>
      ) : !isPending && tasks.length === 0 ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={ListChecks}
            title="还没有后台任务"
            description="从写作台启动模型任务后可在这里查看。"
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-4 p-5">
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="flex items-center gap-3">
              <Segmented
                label="按状态筛选"
                value={filter}
                onChange={setFilter}
                options={FILTERS.map((value) => ({
                  value,
                  label: `${value === "all" ? "全部" : TASK_STATUS_META[value].label} ${count(value)}`,
                }))}
              />
              <SearchInput
                placeholder="搜索任务或项目"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                className="w-64"
              />
            </div>
            <TaskTable
              tasks={visible}
              selectedId={selected?.id}
              onSelect={setSelectedId}
            />
          </div>
          {selected && <TaskDetail task={selected} />}
        </div>
      )}
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title="清理已完成的记录"
        description="只清理全部成功的单节请求和批量记录，失败、中断和进行中的记录保留。"
        footer={
          <>
            <Button onClick={() => setConfirming(false)}>返回</Button>
            <Button
              variant="primary"
              disabled={dismiss.isPending}
              onClick={() => {
                setConfirming(false);
                dismiss.mutate();
              }}
            >
              清理
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-muted">
          清理后这些记录不再出现在任务列表。记录本身不删除，章节和导出件仍可追溯，AI
          调用记录照常保留。
        </p>
      </Dialog>
    </div>
  );
}
