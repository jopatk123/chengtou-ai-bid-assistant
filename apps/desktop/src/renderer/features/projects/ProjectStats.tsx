import {
  Archive,
  CalendarClock,
  FolderKanban,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../../lib/cn";
import { daysUntil } from "../../lib/format";
import type { ProjectSummary } from "../../queries/viewModels";

const URGENT_DAYS = 7;

type Stat = {
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
  attention?: boolean;
};

function stats(projects: ProjectSummary[]): Stat[] {
  const active = projects.filter((project) => !project.archived);
  const urgent = active.filter((project) => {
    if (!project.bidDeadline) return false;
    const days = daysUntil(project.bidDeadline);
    return days >= 0 && days <= URGENT_DAYS;
  });
  return [
    {
      label: "进行中",
      value: active.length,
      hint: "未归档的投标项目",
      icon: FolderKanban,
    },
    {
      label: `${URGENT_DAYS} 天内截止`,
      value: urgent.length,
      hint: urgent[0]?.name ?? "近期没有临近截止的项目",
      icon: CalendarClock,
      attention: urgent.length > 0,
    },
    {
      label: "已归档",
      value: projects.length - active.length,
      hint: "归档后仍可打开查看",
      icon: Archive,
    },
  ];
}

export function ProjectStats({ projects }: { projects: ProjectSummary[] }) {
  return (
    <div className="mb-5 grid grid-cols-3 gap-4">
      {stats(projects).map((stat) => (
        <div
          key={stat.label}
          className="flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3"
        >
          <div
            className={cn(
              "flex size-9 items-center justify-center rounded-md",
              stat.attention
                ? "bg-stale-soft text-stale-fg"
                : "bg-accent-soft text-accent-text",
            )}
          >
            <stat.icon className="size-4.5" strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span
                className={cn(
                  "text-2xl font-semibold tabular-nums",
                  stat.attention ? "text-stale-fg" : "text-fg",
                )}
              >
                {stat.value}
              </span>
              <span className="text-sm text-fg-muted">{stat.label}</span>
            </div>
            <div className="truncate text-xs text-fg-subtle">{stat.hint}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
