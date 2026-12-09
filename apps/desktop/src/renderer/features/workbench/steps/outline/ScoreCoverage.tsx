import { Badge } from "../../../../components/Badge";
import { Section } from "../../../../components/Panel";
import { cn } from "../../../../lib/cn";
import type { ScoreItem } from "../../../../queries/viewModels";
import { useWorkbenchUi } from "../../../../stores/workbench";

export function ScoreCoverage({
  scoreItems,
  titles,
}: {
  scoreItems: ScoreItem[];
  titles: Map<string, string>;
}) {
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  const technical = scoreItems.filter((item) => item.category === "technical");
  const covered = technical.filter((item) => item.mappedNodeId).length;
  const ratio = technical.length ? covered / technical.length : 0;
  return (
    <Section
      title="评分覆盖"
      description="每个技术评分项须映射到一个拟导出的主响应章节。"
      actions={
        <span
          className={cn(
            "text-md font-semibold tabular-nums",
            ratio === 1 ? "text-done-fg" : "text-stale-fg",
          )}
        >
          {covered}/{technical.length}
        </span>
      }
      flush
    >
      <ul className="divide-y divide-line">
        {technical.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={!item.mappedNodeId}
              onClick={() => item.mappedNodeId && selectNode(item.mappedNodeId)}
              className="flex w-full items-center gap-2 px-4 py-2 text-left hover:bg-subtle disabled:hover:bg-transparent"
            >
              <span className="w-7 shrink-0 text-right text-sm font-semibold text-accent-text tabular-nums">
                {item.points}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-fg">
                  {item.name}
                </span>
                <span className="block truncate text-xs text-fg-subtle">
                  {item.mappedNodeId
                    ? titles.get(item.mappedNodeId)
                    : "未映射章节"}
                </span>
              </span>
              {!item.mappedNodeId && <Badge tone="stale">待处理</Badge>}
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}
