import { stepsForMode, type WorkMode } from "@chengtou/contracts";
import { DOT } from "../../components/Badge";
import { Tooltip } from "../../components/Tooltip";
import { cn } from "../../lib/cn";
import type { StepStates } from "../../queries/viewModels";
import { STEP_META, STEP_STATUS_META } from "./labels";

export function StepProgress({
  mode,
  steps,
}: {
  mode: WorkMode;
  steps: StepStates;
}) {
  const keys = stepsForMode(mode);
  const completed = keys.filter((key) => steps[key] === "completed").length;
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex gap-0.5">
        {keys.map((key) => {
          const status = STEP_STATUS_META[steps[key] ?? "not_started"];
          return (
            <Tooltip
              key={key}
              content={`${STEP_META[key].label}：${status.label}`}
            >
              <span
                className={cn(
                  "h-1.5 w-5 rounded-xs",
                  status.tone === "neutral" ? "bg-emphasis" : DOT[status.tone],
                )}
              />
            </Tooltip>
          );
        })}
      </div>
      <span className="text-xs text-fg-subtle tabular-nums">
        {completed}/{keys.length}
      </span>
    </div>
  );
}
