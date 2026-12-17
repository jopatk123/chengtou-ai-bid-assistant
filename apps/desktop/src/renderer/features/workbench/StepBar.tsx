import {
  stepsForMode,
  type StepKey,
  type StepStatus,
  type WorkMode,
} from "@chengtou/contracts";
import { useIsMutating } from "@tanstack/react-query";
import { AlertTriangle, Check } from "lucide-react";
import { Fragment } from "react";
import { Tooltip } from "../../components/Tooltip";
import { cn } from "../../lib/cn";
import type { StepStates } from "../../queries/viewModels";
import { STEP_META, STEP_STATUS_META } from "../shared/labels";

type StepBarProps = {
  projectId: string;
  blocking?: number;
  mode: WorkMode;
  steps: StepStates;
  current: StepKey;
  onSelect: (step: StepKey) => void;
};

const CIRCLE: Record<StepStatus, string> = {
  not_started: "border-line-strong bg-surface text-fg-subtle",
  in_progress: "border-running-fg bg-running-soft text-running-fg",
  awaiting_confirmation: "border-pending-fg bg-pending-soft text-pending-fg",
  completed: "border-done-fg bg-done-fg text-fg-on-status",
  stale: "border-stale-fg bg-stale-soft text-stale-fg",
};

const STATUS_TEXT: Record<StepStatus, string> = {
  not_started: "text-fg-subtle",
  in_progress: "text-running-fg",
  awaiting_confirmation: "text-pending-fg",
  completed: "text-done-fg",
  stale: "text-stale-fg",
};

export function StepBar({
  projectId,
  blocking,
  mode,
  steps,
  current,
  onSelect,
}: StepBarProps) {
  const generating = useIsMutating({
    mutationKey: ["generateOutline", projectId],
  });
  const keys = stepsForMode(mode);
  return (
    <nav
      aria-label="主流程步骤"
      className="flex h-14 shrink-0 items-center border-b border-line bg-surface px-4"
    >
      {keys.map((key, index) => {
        const status =
          key === "outline" && generating
            ? "in_progress"
            : (steps[key] ?? "not_started");
        const label =
          key !== "outline"
            ? STEP_STATUS_META[status].label
            : generating
              ? "生成中"
              : status === "not_started"
                ? steps.analysis === "completed"
                  ? "待生成"
                  : "待解析"
                : status === "in_progress" && blocking
                  ? blocking + " 项待处理"
                  : STEP_STATUS_META[status].label;
        const active = key === current;
        const done = status === "completed";
        return (
          <Fragment key={key}>
            {index > 0 && (
              <div
                className={cn(
                  "mx-2 h-px min-w-4 flex-1",
                  done || steps[keys[index - 1]] === "completed"
                    ? "bg-done-fg/45"
                    : "bg-line-strong",
                )}
              />
            )}
            <Tooltip
              content={`${STEP_META[key].label} · ${label}`}
              side="bottom"
            >
              <button
                type="button"
                aria-current={active ? "step" : undefined}
                onClick={() => onSelect(key)}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors",
                  active
                    ? "bg-accent-soft ring-1 ring-accent/35"
                    : "hover:bg-subtle",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 items-center justify-center rounded-full border text-xs font-semibold tabular-nums",
                    CIRCLE[status],
                  )}
                >
                  {done ? (
                    <Check className="size-3.5" strokeWidth={2.5} />
                  ) : status === "stale" ? (
                    <AlertTriangle className="size-3" strokeWidth={2.25} />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="text-left leading-tight">
                  <span
                    className={cn(
                      "block text-base whitespace-nowrap",
                      active
                        ? "font-semibold text-accent-text"
                        : "font-medium text-fg",
                    )}
                  >
                    {STEP_META[key].label}
                  </span>
                  <span className={cn("block text-2xs", STATUS_TEXT[status])}>
                    {label}
                  </span>
                </span>
              </button>
            </Tooltip>
          </Fragment>
        );
      })}
    </nav>
  );
}
