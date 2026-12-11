import { Eraser, FileDown, ListChecks } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { SearchInput } from "../../components/Input";
import { Segmented } from "../../components/Tabs";
import { useTaskCenter } from "../../queries/tasks";
import type { TaskStatus } from "../../queries/viewModels";
import { notYet, TASK_STATUS_META } from "../shared/labels";
import { PageHeader } from "../shared/PageHeader";
import { TaskDetail } from "./TaskDetail";
import { TaskTable } from "./TaskTable";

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
  const [filter, setFilter] = useState<Filter>("all");
  const [keyword, setKeyword] = useState("");
  const [selectedId, setSelectedId] = useState<string>();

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
            <Button icon={FileDown} unavailable={notYet("M1-09-05")}>
              导出日志
            </Button>
            <Button icon={Eraser} unavailable={notYet("M1-09-05")}>
              清理已完成记录
            </Button>
          </>
        }
      />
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
    </div>
  );
}
