import type { SectionBatchItem, TenderKind } from "@chengtou/contracts";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import {
  retryableBatchItemStatuses,
  sectionBatchItemMeta,
} from "../../queries/sectionBatch";
import { sectionBlockerMessage } from "../../queries/sectionBlockers";
import { modelFailureMessage } from "../../queries/textModel";

/** 批量小节状态列表，写作台批量面板与任务中心共用。 */
export function BatchItemList({
  items,
  tenderKind = "service",
  busy,
  onRetry,
  onOpen,
}: {
  items: SectionBatchItem[];
  tenderKind?: TenderKind;
  busy: boolean;
  onRetry: (item: SectionBatchItem) => void;
  onOpen: (item: SectionBatchItem) => void;
}) {
  return (
    <ul
      aria-label="批量小节状态"
      className="divide-y divide-line rounded-md border border-line bg-surface"
    >
      {items.map((item) => {
        const meta = sectionBatchItemMeta[item.status];
        return (
          <li key={item.chapterId} className="space-y-1 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 break-words text-sm text-fg">
                {`${item.number} ${item.title}`.trim()}
              </span>
              <Badge tone={meta.tone}>{meta.label}</Badge>
              {item.attempts > 1 && (
                <span className="text-xs text-fg-muted">
                  第 {item.attempts} 次
                </span>
              )}
              <div className="ml-auto flex shrink-0 gap-2">
                {retryableBatchItemStatuses.has(item.status) && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => onRetry(item)}
                  >
                    重试
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => onOpen(item)}>
                  查看小节
                </Button>
              </div>
            </div>
            {item.reason && (
              <p className="text-xs text-fg-muted">
                {sectionBlockerMessage(item.reason, tenderKind)}
              </p>
            )}
            {item.failure && (
              <p className="text-xs text-failed-fg">
                {modelFailureMessage(item.failure)}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
