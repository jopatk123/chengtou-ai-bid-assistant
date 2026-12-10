import type { ReactNode } from "react";
import { Badge } from "../../components/Badge";
import type { OutlineNode, ScoreItem } from "../../queries/viewModels";
import { numberedTitles } from "./outline";
import { SourceRef } from "./SourceRef";

export function ScoreList({
  items,
  outline,
  renderMapping,
}: {
  items: ScoreItem[];
  outline: OutlineNode[];
  renderMapping?: (item: ScoreItem) => ReactNode;
}) {
  const titles = numberedTitles(outline);
  const groups = [
    { key: "technical", label: "技术评分项" },
    { key: "business", label: "商务评分项" },
  ] as const;
  return (
    <div className="divide-y divide-line">
      {groups.map((group) => {
        const rows = items.filter((item) => item.category === group.key);
        if (!rows.length) return null;
        const total = rows.reduce((sum, item) => sum + item.points, 0);
        return (
          <section key={group.key}>
            <h3 className="flex items-center justify-between bg-subtle px-3 py-1.5 text-xs font-semibold text-fg-muted">
              {group.label}
              <span className="font-normal tabular-nums">合计 {total} 分</span>
            </h3>
            {rows.map((item) => (
              <div
                key={item.id}
                className="border-t border-line px-3 py-2.5 first:border-t-0"
              >
                <div className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 text-sm font-medium text-fg">
                    {item.name}
                  </span>
                  <span className="text-sm font-semibold text-accent-text tabular-nums">
                    {item.points} 分
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-fg-subtle">
                  {item.criterion}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <SourceRef target={item.source} />
                  {group.key === "technical" &&
                    !renderMapping &&
                    (item.mappedNodeId ? (
                      <Badge tone="done">
                        → {titles.get(item.mappedNodeId)}
                      </Badge>
                    ) : (
                      <Badge tone="stale">未映射章节</Badge>
                    ))}
                </div>
                {group.key === "technical" && renderMapping?.(item)}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
