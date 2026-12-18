import {
  type StepKey,
  type StepStatus,
  type WorkMode,
} from "@chengtou/contracts";
import { useIsMutating } from "@tanstack/react-query";
import { AlertTriangle, Check } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip } from "../../components/Tooltip";
import { cn } from "../../lib/cn";
import type { StepStates } from "../../queries/viewModels";
import { STEP_META, STEP_STATUS_META } from "../shared/labels";
import {
  resolvedStepStatus,
  stageAggregateStatus,
  STEP_BAR_STAGES,
  stepAccessibleName,
  stepStatusLabel,
  targetStepForStage,
  visibleStepsForStage,
} from "./step-bar-model";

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

export function StepBar({
  projectId,
  blocking,
  mode,
  steps,
  current,
  onSelect,
}: StepBarProps) {
  const generating =
    useIsMutating({ mutationKey: ["generateOutline", projectId] }) > 0;
  const statusOf = (key: StepKey) => resolvedStepStatus(key, steps, generating);
  const labelOf = (key: StepKey) =>
    stepStatusLabel(key, statusOf(key), { generating, blocking, steps });

  return (
    <nav
      aria-label="主流程步骤"
      className="flex h-14 shrink-0 items-center gap-2 overflow-x-auto border-b border-line bg-surface px-3"
    >
      {STEP_BAR_STAGES.map((stage, index) => {
        const members = visibleStepsForStage(stage, mode);
        const first = members[0];
        if (!first) return null;
        const aggregate = stageAggregateStatus(members, statusOf);
        const craft = stage.id === "craft";
        const status = craft ? aggregate : statusOf(first);
        const statusLabel = craft
          ? STEP_STATUS_META[status].label
          : labelOf(first);
        const active = craft ? members.includes(current) : first === current;
        return (
          <div
            key={stage.id}
            className={cn(
              "flex shrink-0 items-center gap-1 rounded-md",
              craft && active && "bg-accent-soft/70 px-1",
            )}
          >
            <BarButton
              name={
                craft ? stage.label : stepAccessibleName(first, statusLabel)
              }
              hint={`${stage.label} · ${statusLabel}`}
              current={!craft && active}
              className={cn(
                "flex items-center gap-2 px-2.5 py-1.5",
                active && "font-semibold text-accent-text",
                !craft && active && "bg-accent-soft ring-1 ring-accent/35",
              )}
              onClick={() =>
                onSelect(targetStepForStage(stage, mode, statusOf) ?? first)
              }
            >
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full border text-xs font-semibold",
                  CIRCLE[status],
                )}
              >
                {glyph(status, true) ?? index + 1}
              </span>
              <span className="min-[44rem]:hidden">{stage.short}</span>
              <span className="hidden min-[44rem]:inline">{stage.label}</span>
              {!craft && (
                <span className="hidden text-xs font-normal text-fg-muted xl:inline">
                  {statusLabel}
                </span>
              )}
            </BarButton>
            {craft &&
              members.map((key) => {
                const sl = labelOf(key);
                const on = key === current;
                return (
                  <BarButton
                    key={key}
                    name={stepAccessibleName(key, sl)}
                    hint={`${STEP_META[key].label} · ${sl}`}
                    current={on}
                    className={cn(
                      "flex items-center gap-1 px-2 py-1 text-sm",
                      on &&
                        "bg-surface font-semibold text-accent-text ring-1 ring-accent/35",
                    )}
                    onClick={() => onSelect(key)}
                  >
                    {glyph(statusOf(key))}
                    {STEP_META[key].short}
                    <span className="hidden text-xs font-normal text-fg-muted xl:inline">
                      {sl}
                    </span>
                  </BarButton>
                );
              })}
          </div>
        );
      })}
    </nav>
  );
}

function glyph(status: StepStatus, wide = false) {
  if (status === "completed")
    return (
      <Check
        className={wide ? "size-3.5" : "size-3 text-done-fg"}
        strokeWidth={2.5}
      />
    );
  if (status === "stale")
    return (
      <AlertTriangle
        className={wide ? "size-3" : "size-3 text-stale-fg"}
        strokeWidth={2.25}
      />
    );
}

function BarButton({
  name,
  hint,
  current,
  className,
  onClick,
  children,
}: {
  name: string;
  hint: string;
  current?: boolean;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip content={hint} side="bottom">
      <button
        type="button"
        aria-label={name}
        aria-current={current ? "step" : undefined}
        onClick={onClick}
        className={cn(
          "shrink-0 rounded-md whitespace-nowrap transition-colors hover:bg-subtle",
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}
