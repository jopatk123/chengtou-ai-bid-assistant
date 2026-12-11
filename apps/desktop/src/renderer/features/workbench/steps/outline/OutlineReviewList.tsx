import type { OutlineReviewIssue } from "@chengtou/contracts";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Check,
  Crosshair,
  Lightbulb,
  type LucideIcon,
  Undo2,
  X,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button, IconButton } from "../../../../components/Button";
import { Input } from "../../../../components/Input";
import { Section } from "../../../../components/Panel";
import { cn } from "../../../../lib/cn";
import type { Provenance } from "../../../../queries/viewModels";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { AiMark } from "../../AiMark";

const SEVERITY: Record<
  OutlineReviewIssue["severity"],
  { icon: LucideIcon; className: string; label: string }
> = {
  error: { icon: AlertOctagon, className: "text-failed-fg", label: "问题" },
  warning: { icon: AlertTriangle, className: "text-stale-fg", label: "提醒" },
  suggestion: { icon: Lightbulb, className: "text-running-fg", label: "建议" },
};

export function OutlineReviewList({
  issues,
  description,
  provenance,
  titles,
  unavailable,
}: {
  issues: OutlineReviewIssue[];
  description: string;
  provenance?: Provenance;
  titles?: Map<string, string>;
  unavailable?: string;
}) {
  const open = issues.filter((issue) => issue.disposition === "open");
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          审核意见
          {provenance && <AiMark provenance={provenance} />}
        </span>
      }
      description={description}
      actions={
        <Badge tone={open.length ? "stale" : "done"}>
          {open.length} 条待处理
        </Badge>
      }
      flush
    >
      <OutlineReviewIssues
        issues={issues}
        titles={titles}
        unavailable={unavailable}
      />
    </Section>
  );
}

/** 意见条目与处理动作；列表外壳由调用方决定。 */
export function OutlineReviewIssues({
  issues,
  titles,
  onAdopt,
  onIgnore,
  onReopen,
  pending,
  unavailable,
}: {
  issues: OutlineReviewIssue[];
  /** 传入后可在目录树中定位意见所属节点。 */
  titles?: Map<string, string>;
  onAdopt?: (issue: OutlineReviewIssue) => void;
  onIgnore?: (issue: OutlineReviewIssue, reason: string) => void;
  onReopen?: (issue: OutlineReviewIssue) => void;
  pending?: boolean;
  /** 传入后处理按钮置灰并说明原因（演示数据不保存处理记录）。 */
  unavailable?: string;
}) {
  const open = issues.filter((issue) => issue.disposition === "open");
  const handled = issues.filter((issue) => issue.disposition !== "open");
  return (
    <>
      {issues.length === 0 && (
        <p className="px-4 py-3 text-sm text-fg-muted">
          未发现需要处理的意见。
        </p>
      )}
      <ul className="divide-y divide-line">
        {open.map((issue) => (
          <ReviewRow
            key={issue.id}
            issue={issue}
            titles={titles}
            onAdopt={onAdopt}
            onIgnore={onIgnore}
            onReopen={onReopen}
            pending={pending}
            unavailable={unavailable}
          />
        ))}
      </ul>
      {handled.length > 0 && (
        <details className="group border-t border-line">
          <summary className="cursor-default list-none px-4 py-2 text-xs text-fg-subtle hover:text-fg-muted">
            已处理 {handled.length} 条
          </summary>
          <ul className="divide-y divide-line border-t border-line bg-subtle/50">
            {handled.map((issue) => (
              <ReviewRow
                key={issue.id}
                issue={issue}
                titles={titles}
                onAdopt={onAdopt}
                onIgnore={onIgnore}
                onReopen={onReopen}
                pending={pending}
                unavailable={unavailable}
              />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function ReviewRow({
  issue,
  titles,
  onAdopt,
  onIgnore,
  onReopen,
  pending,
  unavailable,
}: {
  issue: OutlineReviewIssue;
  titles?: Map<string, string>;
  onAdopt?: (issue: OutlineReviewIssue) => void;
  onIgnore?: (issue: OutlineReviewIssue, reason: string) => void;
  onReopen?: (issue: OutlineReviewIssue) => void;
  pending?: boolean;
  unavailable?: string;
}) {
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  const [ignoring, setIgnoring] = useState(false);
  const [reason, setReason] = useState("");
  const severity = SEVERITY[issue.severity];
  const handled = issue.disposition !== "open";
  const reasonReady = reason.trim().length > 0;
  return (
    <li className={cn("px-4 py-3", handled && "opacity-70")}>
      <div className="flex items-start gap-2">
        <severity.icon
          className={cn("mt-0.5 size-3.5 shrink-0", severity.className)}
          strokeWidth={2}
        />
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-1.5 text-2xs text-fg-subtle">
            <span>{issue.checker === "ai" ? "AI 检查" : "程序检查"}</span>
            <span>·</span>
            <span>{severity.label}</span>
            {issue.disposition === "adopted" && (
              <Badge tone="done">已采纳</Badge>
            )}
            {issue.disposition === "ignored" && <Badge>已忽略</Badge>}
          </div>
          <p className="selectable text-sm text-fg">{issue.message}</p>
          {issue.proposal && (
            <p className="selectable mt-1.5 flex gap-1.5 rounded-sm bg-subtle px-2 py-1.5 text-xs text-fg-muted">
              <ArrowRight className="mt-px size-3 shrink-0" />
              {issue.proposal}
            </p>
          )}
          {issue.ignoreReason && (
            <p className="mt-1 text-xs text-fg-subtle">
              理由：{issue.ignoreReason}
            </p>
          )}
          {!handled && ignoring && onIgnore && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Input
                className="h-7 w-64 text-sm"
                maxLength={200}
                placeholder="忽略理由（必填）"
                aria-label="忽略理由"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <Button
                size="sm"
                icon={X}
                disabled={pending || !reasonReady}
                onClick={() => onIgnore(issue, reason.trim())}
              >
                确认忽略
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setIgnoring(false)}
              >
                取消
              </Button>
            </div>
          )}
          {!handled && !ignoring && (
            <div className="mt-2 flex items-center gap-1.5">
              <Button
                size="sm"
                icon={Check}
                disabled={pending}
                unavailable={unavailable}
                onClick={() => onAdopt?.(issue)}
              >
                {issue.proposal ? "采纳意见" : "标记已处理"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={X}
                disabled={pending}
                unavailable={unavailable}
                onClick={() => setIgnoring(true)}
              >
                忽略
              </Button>
              {titles && issue.nodeId && (
                <span className="ml-auto">
                  <IconButton
                    size="sm"
                    icon={Crosshair}
                    label={`定位到 ${titles.get(issue.nodeId) ?? "章节"}`}
                    onClick={() => issue.nodeId && selectNode(issue.nodeId)}
                  />
                </span>
              )}
            </div>
          )}
          {handled && onReopen && (
            <div className="mt-2">
              <Button
                size="sm"
                variant="ghost"
                icon={Undo2}
                disabled={pending}
                unavailable={unavailable}
                onClick={() => onReopen(issue)}
              >
                撤销处理
              </Button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
