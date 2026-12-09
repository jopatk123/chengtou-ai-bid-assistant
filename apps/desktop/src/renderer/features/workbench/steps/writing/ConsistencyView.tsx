import { CheckCircle2, RefreshCw, Scale } from "lucide-react";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import type { ConsistencyIssue } from "../../../../queries/writing";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { notYet } from "../../../shared/labels";

/** 全文一致性核对（FR-WRT-08）：程序维护台账，跨节核对人员、数字、名称和承诺口径。 */
export function ConsistencyView({
  issues,
  checkedAt,
  titles,
  onOpenNode,
}: {
  issues: ConsistencyIssue[];
  checkedAt?: string;
  titles: Map<string, string>;
  onOpenNode: () => void;
}) {
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  return (
    <div className="p-5">
      <Section
        title="全文一致性"
        description={
          checkedAt
            ? `${formatDateTime(checkedAt)} 核对 · 冲突逐条列出，点击章节跳转`
            : "尚未核对"
        }
        actions={
          <Button size="sm" icon={RefreshCw} unavailable={notYet("M1-05-10")}>
            重新核对
          </Button>
        }
        flush
      >
        {issues.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="未发现口径冲突"
            className="py-10"
          />
        ) : (
          <ul className="divide-y divide-line">
            {issues.map((issue) => (
              <li key={issue.id} className="flex gap-3 px-4 py-3">
                <Scale
                  className="mt-0.5 size-4 shrink-0 text-stale-fg"
                  strokeWidth={1.75}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-fg">
                    {issue.subject}
                  </div>
                  <p className="selectable mt-0.5 text-sm text-fg-muted">
                    {issue.detail}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {issue.nodeIds.map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          selectNode(id);
                          onOpenNode();
                        }}
                        className="rounded-xs border border-line bg-surface px-1.5 py-px text-xs text-fg-muted hover:border-accent hover:text-accent-text"
                      >
                        {titles.get(id) ?? id}
                      </button>
                    ))}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
