import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Check,
  Crosshair,
  Lightbulb,
  type LucideIcon,
  X,
} from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button, IconButton } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { cn } from "../../../../lib/cn";
import { formatDateTime } from "../../../../lib/format";
import type {
  OutlineReview,
  OutlineReviewItem,
  ReviewSeverity,
} from "../../../../queries/outline";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { notYet } from "../../../shared/labels";
import { AiMark } from "../../AiMark";

const SEVERITY: Record<
  ReviewSeverity,
  { icon: LucideIcon; className: string; label: string }
> = {
  error: { icon: AlertOctagon, className: "text-failed-fg", label: "问题" },
  warning: { icon: AlertTriangle, className: "text-stale-fg", label: "提醒" },
  suggestion: { icon: Lightbulb, className: "text-running-fg", label: "建议" },
};

export function OutlineReviewList({
  review,
  titles,
}: {
  review: OutlineReview;
  titles: Map<string, string>;
}) {
  const open = review.items.filter((item) => item.state === "open");
  const handled = review.items.filter((item) => item.state !== "open");
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          审核意见
          {review.provenance && <AiMark provenance={review.provenance} />}
        </span>
      }
      description={
        review.reviewedAt
          ? `${formatDateTime(review.reviewedAt)} 审核 · 意见不会自动修改目录`
          : "尚未审核"
      }
      actions={
        <Badge tone={open.length ? "stale" : "done"}>
          {open.length} 条待处理
        </Badge>
      }
      flush
    >
      <ul className="divide-y divide-line">
        {open.map((item) => (
          <ReviewRow key={item.id} item={item} titles={titles} />
        ))}
      </ul>
      {handled.length > 0 && (
        <details className="group border-t border-line">
          <summary className="cursor-default list-none px-4 py-2 text-xs text-fg-subtle hover:text-fg-muted">
            已处理 {handled.length} 条
          </summary>
          <ul className="divide-y divide-line border-t border-line bg-subtle/50">
            {handled.map((item) => (
              <ReviewRow key={item.id} item={item} titles={titles} />
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

function ReviewRow({
  item,
  titles,
}: {
  item: OutlineReviewItem;
  titles: Map<string, string>;
}) {
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  const severity = SEVERITY[item.severity];
  const handled = item.state !== "open";
  return (
    <li className={cn("px-4 py-3", handled && "opacity-70")}>
      <div className="flex items-start gap-2">
        <severity.icon
          className={cn("mt-0.5 size-3.5 shrink-0", severity.className)}
          strokeWidth={2}
        />
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-1.5 text-2xs text-fg-subtle">
            <span>{item.checker === "ai" ? "AI 检查" : "程序检查"}</span>
            <span>·</span>
            <span>{severity.label}</span>
            {item.state === "adopted" && <Badge tone="done">已采纳</Badge>}
            {item.state === "ignored" && <Badge>已忽略</Badge>}
          </div>
          <p className="selectable text-sm text-fg">{item.message}</p>
          {item.proposal && (
            <p className="selectable mt-1.5 flex gap-1.5 rounded-sm bg-subtle px-2 py-1.5 text-xs text-fg-muted">
              <ArrowRight className="mt-px size-3 shrink-0" />
              {item.proposal}
            </p>
          )}
          {item.ignoreReason && (
            <p className="mt-1 text-xs text-fg-subtle">
              理由：{item.ignoreReason}
            </p>
          )}
          {!handled && (
            <div className="mt-2 flex items-center gap-1.5">
              <Button size="sm" icon={Check} unavailable={notYet("M1-03-05")}>
                {item.proposal ? "预览并采纳" : "标记已处理"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={X}
                unavailable={notYet("M1-03-05")}
              >
                忽略
              </Button>
              {item.nodeId && (
                <span className="ml-auto">
                  <IconButton
                    size="sm"
                    icon={Crosshair}
                    label={`定位到 ${titles.get(item.nodeId) ?? "章节"}`}
                    onClick={() => item.nodeId && selectNode(item.nodeId)}
                  />
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
