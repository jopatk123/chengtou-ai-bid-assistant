import type { StepKey, StepStatus } from "@chengtou/contracts";
import type { ReactNode } from "react";
import { Badge } from "../../../components/Badge";
import { cn } from "../../../lib/cn";
import { useScrollMemory } from "../../../lib/scroll-memory";
import { useNavigation } from "../../../stores/navigation";
import { STEP_META, STEP_STATUS_META } from "../../shared/labels";

type StepFrameProps = {
  step: StepKey;
  status: StepStatus;
  description: string;
  summary?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
};

export function StepFrame({
  step,
  status,
  description,
  summary,
  actions,
  children,
}: StepFrameProps) {
  const meta = STEP_META[step];
  const statusMeta = STEP_STATUS_META[status];
  const projectId = useNavigation((state) =>
    state.route.name === "workbench" ? state.route.projectId : "",
  );
  const contentRef = useScrollMemory<HTMLDivElement>(`${projectId}:${step}`);
  return (
    <div className="flex h-full flex-col bg-app">
      <header className="flex shrink-0 items-start gap-3 border-b border-line bg-surface px-5 py-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-text">
          <meta.icon className="size-5" strokeWidth={1.75} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-lg font-semibold whitespace-nowrap text-fg">
              {meta.label}
            </h2>
            <Badge tone={statusMeta.tone} dot>
              {statusMeta.label}
            </Badge>
            {summary && (
              <div className="ml-2 flex items-center gap-4 border-l border-line pl-3">
                {summary}
              </div>
            )}
          </div>
          <p className="mt-0.5 line-clamp-2 text-xs text-fg-subtle">
            {description}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      </header>
      <div ref={contentRef} className="min-h-0 flex-1 overflow-auto">
        {children}
      </div>
    </div>
  );
}

const METRIC_TONE = {
  normal: "text-fg",
  attention: "text-stale-fg",
  danger: "text-failed-fg",
} as const;

export function Metric({
  label,
  value,
  tone = "normal",
}: {
  label: string;
  value: ReactNode;
  tone?: keyof typeof METRIC_TONE;
}) {
  return (
    <span className="flex items-baseline gap-1.5 whitespace-nowrap">
      <span className="text-xs text-fg-subtle">{label}</span>
      <span
        className={cn("text-md font-semibold tabular-nums", METRIC_TONE[tone])}
      >
        {value}
      </span>
    </span>
  );
}
