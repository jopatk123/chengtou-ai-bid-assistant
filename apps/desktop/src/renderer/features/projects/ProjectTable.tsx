import { resolveStepForMode } from "@chengtou/contracts";
import {
  Archive,
  Copy,
  FolderOpen,
  MoreHorizontal,
  PencilLine,
  Trash2,
} from "lucide-react";
import { Badge } from "../../components/Badge";
import { EmptyState } from "../../components/EmptyState";
import { Menu, MenuItem, MenuSeparator } from "../../components/Menu";
import { daysUntil, formatDateTime } from "../../lib/format";
import { isDemoMode } from "../../queries/dataSource";
import type { ProjectSummary } from "../../queries/viewModels";
import { useNavigation } from "../../stores/navigation";
import { MODE_LABEL, NOT_AVAILABLE, STEP_META } from "../shared/labels";
import { StepProgress } from "../shared/StepProgress";

function stayStep(project: ProjectSummary) {
  return resolveStepForMode(project.mode, undefined, project.lastStep);
}

function Deadline({ iso }: { iso?: string }) {
  if (!iso) return <span className="text-fg-subtle">—</span>;
  const days = daysUntil(iso);
  return (
    <div className="flex items-center gap-2">
      <span className="tabular-nums">{formatDateTime(iso)}</span>
      {days >= 0 && days <= 7 && <Badge tone="stale">剩 {days} 天</Badge>}
    </div>
  );
}

export function ProjectTable({
  projects,
  onRename,
  onCopy,
  onArchive,
  onRemove,
}: {
  projects: ProjectSummary[];
  onRename: (project: ProjectSummary) => void;
  onCopy: (project: ProjectSummary) => void;
  onArchive: (project: ProjectSummary) => void;
  onRemove: (project: ProjectSummary) => void;
}) {
  const navigate = useNavigation((state) => state.navigate);
  const open = (project: ProjectSummary) =>
    navigate({
      name: "workbench",
      projectId: project.id,
      step: stayStep(project),
    });

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface">
      <table className="w-full table-fixed border-collapse text-left">
        <colgroup>
          <col />
          <col className="w-28" />
          <col className="w-52" />
          <col className="w-48" />
          <col className="w-32" />
          <col className="w-12" />
        </colgroup>
        <thead className="bg-subtle text-xs text-fg-muted">
          <tr className="h-9 border-b border-line">
            <th className="px-4 font-medium">项目名称</th>
            <th className="px-3 font-medium">工作模式</th>
            <th className="px-3 font-medium">进度</th>
            <th className="px-3 font-medium">投标截止</th>
            <th className="px-3 font-medium">最后修改</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {projects.map((project) => (
            <tr
              key={project.id}
              onClick={() => open(project)}
              className="group h-16 border-b border-line last:border-b-0 hover:bg-subtle"
            >
              <td className="px-4">
                <div className="flex items-center gap-2">
                  <span className="truncate text-md font-semibold text-fg group-hover:text-accent-text">
                    {project.name}
                  </span>
                  {project.archived && <Badge outline>已归档</Badge>}
                </div>
                <div className="mt-0.5 truncate text-xs text-fg-subtle">
                  <span className="font-mono">{project.tenderNo}</span>
                  {project.tenderNo && project.purchaser && (
                    <span className="mx-1.5">·</span>
                  )}
                  {project.purchaser}
                </div>
              </td>
              <td className="px-3">
                <Badge tone="accent">{MODE_LABEL[project.mode]}</Badge>
              </td>
              <td className="px-3">
                <StepProgress mode={project.mode} steps={project.steps} />
                <div className="mt-1 text-xs text-fg-subtle">
                  上次停留：{STEP_META[stayStep(project)].label}
                </div>
              </td>
              <td className="px-3 text-sm text-fg-muted">
                <Deadline iso={project.bidDeadline} />
              </td>
              <td className="px-3 text-sm text-fg-muted tabular-nums">
                {formatDateTime(project.updatedAt)}
              </td>
              <td className="pr-3" onClick={(event) => event.stopPropagation()}>
                <Menu
                  trigger={
                    <button
                      type="button"
                      aria-label="更多操作"
                      className="inline-flex size-7 items-center justify-center rounded-md text-fg-subtle hover:bg-muted hover:text-fg"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  }
                >
                  <MenuItem icon={FolderOpen} onSelect={() => open(project)}>
                    打开工作台
                  </MenuItem>
                  <MenuItem
                    icon={PencilLine}
                    unavailable={isDemoMode ? NOT_AVAILABLE : undefined}
                    onSelect={() => onRename(project)}
                  >
                    重命名
                  </MenuItem>
                  <MenuItem
                    icon={Copy}
                    unavailable={isDemoMode ? NOT_AVAILABLE : undefined}
                    onSelect={() => onCopy(project)}
                  >
                    复制项目
                  </MenuItem>
                  <MenuItem
                    icon={Archive}
                    unavailable={isDemoMode ? NOT_AVAILABLE : undefined}
                    onSelect={() => onArchive(project)}
                  >
                    {project.archived ? "取消归档" : "归档"}
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem
                    icon={Trash2}
                    danger
                    unavailable={isDemoMode ? NOT_AVAILABLE : undefined}
                    onSelect={() => onRemove(project)}
                  >
                    移入回收站
                  </MenuItem>
                </Menu>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {projects.length === 0 && (
        <EmptyState
          title="没有符合条件的项目"
          description="调整筛选条件或搜索关键词后再试。"
        />
      )}
    </div>
  );
}
