import { History, PencilLine, UserSearch } from "lucide-react";
import { Fragment } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { cn } from "../../../../lib/cn";
import { formatDateTime } from "../../../../lib/format";
import type {
  DemoFactGroup,
  DemoFactItem,
  MissingStrategy,
} from "../../../../queries/facts";
import { useWorkbenchUi } from "../../../../stores/workbench";
import {
  FACT_GROUP_LABEL,
  FACT_SOURCE_META,
  MISSING_STRATEGY_META,
  notYet,
} from "../../../shared/labels";
import { FactValue } from "../../FactValue";
import { SourceRef } from "../../SourceRef";

const GROUPS = Object.keys(FACT_GROUP_LABEL) as DemoFactGroup[];

type FactTableProps = {
  items: DemoFactItem[];
  defaultStrategy: MissingStrategy;
  titles: Map<string, string>;
  selectedId?: string;
  onSelect: (id: string) => void;
};

export function FactTable({
  items,
  defaultStrategy,
  titles,
  selectedId,
  onSelect,
}: FactTableProps) {
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <thead className="bg-subtle text-xs text-fg-muted">
        <tr className="h-8 border-b border-line text-left">
          <th className="w-36 px-4 font-medium">事实</th>
          <th className="px-2 font-medium">统一口径</th>
          <th className="w-24 px-2 font-medium">来源</th>
          <th className="w-14 px-4 text-right font-medium">引用</th>
        </tr>
      </thead>
      {GROUPS.map((group) => {
        const rows = items.filter((item) => item.group === group);
        if (!rows.length) return null;
        return (
          <tbody key={group}>
            <tr className="border-b border-line bg-subtle/60">
              <th
                colSpan={4}
                className="px-4 py-1 text-left text-2xs font-semibold tracking-wider text-fg-subtle"
              >
                {FACT_GROUP_LABEL[group]}
                <span className="ml-1.5 font-normal">{rows.length}</span>
              </th>
            </tr>
            {rows.map((fact) => (
              <FactRow
                key={fact.id}
                fact={fact}
                defaultStrategy={defaultStrategy}
                titles={titles}
                selected={fact.id === selectedId}
                onSelect={() => onSelect(fact.id)}
              />
            ))}
          </tbody>
        );
      })}
    </table>
  );
}

type FactRowProps = {
  fact: DemoFactItem;
  defaultStrategy: MissingStrategy;
  titles: Map<string, string>;
  selected: boolean;
  onSelect: () => void;
};

function FactRow({
  fact,
  defaultStrategy,
  titles,
  selected,
  onSelect,
}: FactRowProps) {
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  const source = FACT_SOURCE_META[fact.source];
  const strategy = fact.strategy ?? defaultStrategy;
  return (
    <Fragment>
      <tr
        onClick={onSelect}
        aria-selected={selected}
        className={cn(
          "border-b border-line align-top",
          selected ? "bg-accent-soft" : "hover:bg-subtle",
        )}
      >
        <td
          className={cn(
            "px-4 py-2 font-medium",
            selected ? "text-accent-text" : "text-fg",
          )}
        >
          {fact.name}
        </td>
        <td className="px-2 py-2 text-fg">
          <FactValue fact={fact} />
          {fact.changedAt && (
            <Badge tone="stale" className="ml-1.5 align-middle">
              <History className="size-3" />
              已变更
            </Badge>
          )}
          {fact.source === "ai" && fact.value !== null && !fact.verified && (
            <Badge tone="stale" className="ml-1.5 align-middle">
              待核实
            </Badge>
          )}
        </td>
        <td className="px-2 py-2">
          <Badge tone={source.tone}>{source.label}</Badge>
        </td>
        <td className="px-4 py-2 text-right text-xs text-fg-muted tabular-nums">
          {fact.referencedBy.length} 节
        </td>
      </tr>
      {selected && (
        <tr className="border-b border-line bg-accent-soft/40">
          <td colSpan={4} className="px-4 pt-1 pb-3">
            <div className="flex items-start gap-4">
              <dl className="grid min-w-0 flex-1 grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
                <dt className="text-fg-subtle">来源</dt>
                <dd className="flex flex-wrap items-center gap-1.5 text-fg-muted">
                  {fact.sourceNote ?? source.label}
                  {fact.sourceRef && <SourceRef target={fact.sourceRef} />}
                </dd>
                <dt className="text-fg-subtle">缺值方式</dt>
                <dd className="text-fg-muted">
                  {MISSING_STRATEGY_META[strategy].label}
                  {fact.strategy ? "（单条覆盖）" : "（项目默认）"}
                </dd>
                {fact.changedAt && (
                  <>
                    <dt className="text-fg-subtle">最近变更</dt>
                    <dd className="text-fg-muted">
                      {formatDateTime(fact.changedAt)}，引用它的章节已标记待复核
                    </dd>
                  </>
                )}
                <dt className="text-fg-subtle">引用章节</dt>
                <dd className="flex flex-wrap gap-1">
                  {fact.referencedBy.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        selectNode(id);
                      }}
                      className="rounded-xs border border-line bg-surface px-1.5 py-px text-fg-muted hover:border-accent hover:text-accent-text"
                    >
                      {titles.get(id) ?? id}
                    </button>
                  ))}
                </dd>
              </dl>
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <Button
                  size="sm"
                  icon={PencilLine}
                  unavailable={notYet("M1-04-05")}
                >
                  编辑
                </Button>
                {fact.group === "people" && (
                  <Button
                    size="sm"
                    icon={UserSearch}
                    unavailable={notYet("M1-04-04")}
                  >
                    从资信库选人
                  </Button>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}
