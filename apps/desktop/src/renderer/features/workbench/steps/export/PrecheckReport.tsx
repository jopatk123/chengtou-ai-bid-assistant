import type { StepKey } from "@chengtou/contracts";
import {
  AlertOctagon,
  ClipboardList,
  Crosshair,
  type LucideIcon,
  TriangleAlert,
} from "lucide-react";
import { IconButton } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { cn } from "../../../../lib/cn";
import { formatDateTime } from "../../../../lib/format";
import type {
  ExportKind,
  Precheck,
  PrecheckIssue,
} from "../../../../queries/export";
import { STEP_META } from "../../../shared/labels";
import { groupByOutcome, type IssueOutcome } from "./precheck";

const OUTCOME_META: Record<
  IssueOutcome,
  { title: (kind: ExportKind) => string; icon: LucideIcon; className: string }
> = {
  block: {
    title: () => "阻止导出",
    icon: AlertOctagon,
    className: "text-failed-fg",
  },
  keep: {
    title: () => "保留占位并列入问题清单",
    icon: TriangleAlert,
    className: "text-stale-fg",
  },
  note: {
    title: () => "记入清单",
    icon: ClipboardList,
    className: "text-fg-subtle",
  },
};

const ORDER: IssueOutcome[] = ["block", "keep", "note"];

export function PrecheckReport({
  precheck,
  kind,
  onLocate,
}: {
  precheck: Precheck;
  kind: ExportKind;
  onLocate: (step: StepKey, nodeId?: string) => void;
}) {
  const groups = groupByOutcome(precheck.issues, kind);
  return (
    <Section
      title="预检结果"
      description={`快照 ${precheck.snapshotId} · ${formatDateTime(precheck.checkedAt)} · 按${kind === "draft" ? "草稿" : "定稿"}规则归类`}
      flush
    >
      {ORDER.map((outcome) => {
        const items = groups[outcome];
        if (!items.length) return null;
        const meta = OUTCOME_META[outcome];
        return (
          <div key={outcome} className="border-b border-line last:border-b-0">
            <h4
              className={cn(
                "flex items-center gap-1.5 bg-subtle px-4 py-1.5 text-xs font-semibold",
                meta.className,
              )}
            >
              <meta.icon className="size-3.5" strokeWidth={2} />
              {meta.title(kind)}
              <span className="font-normal tabular-nums">{items.length}</span>
            </h4>
            <ul className="divide-y divide-line">
              {items.map((issue) => (
                <IssueRow key={issue.id} issue={issue} onLocate={onLocate} />
              ))}
            </ul>
          </div>
        );
      })}
    </Section>
  );
}

function IssueRow({
  issue,
  onLocate,
}: {
  issue: PrecheckIssue;
  onLocate: (step: StepKey, nodeId?: string) => void;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-2 text-sm">
      <span className="w-24 shrink-0 text-xs text-fg-subtle">
        {issue.category}
      </span>
      <span className="selectable min-w-0 flex-1 text-fg">{issue.message}</span>
      <IconButton
        size="sm"
        icon={Crosshair}
        label={`定位到「${STEP_META[issue.step].label}」`}
        onClick={() => onLocate(issue.step, issue.nodeId)}
      />
    </li>
  );
}
