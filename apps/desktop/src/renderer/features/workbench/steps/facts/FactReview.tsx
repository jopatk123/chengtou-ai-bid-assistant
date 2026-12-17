import {
  factNeedsVerification,
  hasFactValue,
  type FactItem,
  type FactSheet,
} from "@chengtou/contracts";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Input } from "../../../../components/Input";
import { FACT_SOURCE_META } from "../../../shared/labels";
import { SourceRef } from "../../SourceRef";

function stateOf(item: FactItem, sheet: FactSheet) {
  if (!hasFactValue(item.value)) {
    const strategy =
      item.valueStrategy === "inherit"
        ? sheet.defaultStrategy
        : item.valueStrategy;
    return strategy === "omit" ? "已略过" : "缺失";
  }
  if (factNeedsVerification(item)) return "待核实";
  if (item.status === "stale") return "待复核";
  return item.status === "confirmed" ? "已确认" : "待确认";
}

export function FactReview({
  sheet,
  busy,
  verify,
  change,
}: {
  sheet: FactSheet;
  busy: boolean;
  verify: (id: string) => void;
  change: (item: FactItem, value: string, omit: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("全部");
  const rows = sheet.items.map((item) => ({
    item,
    state: stateOf(item, sheet),
  }));
  const filters = [
    "全部",
    "缺失",
    "待核实",
    "待复核",
    "待确认",
    "已确认",
    "已略过",
  ];
  const shown = rows.filter(
    ({ item, state }) =>
      (filter === "全部" || state === filter) &&
      [item.label, item.value, item.sourceRef.note]
        .join(" ")
        .includes(query.trim()),
  );
  if (!rows.length)
    return (
      <p className="text-sm text-fg-muted">
        可用 AI 起草，或在「更多操作」里导入公司资料、手动新增事实。
      </p>
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((name) => {
          const count =
            name === "全部"
              ? rows.length
              : rows.filter((r) => r.state === name).length;
          return count || filter === name ? (
            <Button
              key={name}
              size="sm"
              aria-pressed={filter === name}
              variant={filter === name ? "primary" : "ghost"}
              onClick={() => setFilter(name)}
            >
              {name} {count}
            </Button>
          ) : null;
        })}
        <div className="ml-auto max-w-48">
          <Input
            aria-label="搜索事实"
            placeholder="搜索事实或来源"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      {!shown.length && <p>没有匹配的事实</p>}
      {sheet.groups.map((group) => {
        const items = shown.filter((r) => r.item.groupId === group.id);
        if (!items.length) return null;
        const pending = items.filter(
          (r) => r.state.startsWith("待") || r.state === "缺失",
        ).length;
        return (
          <details
            key={group.id}
            open={!!pending || !!query || filter !== "全部"}
            className="rounded-md border border-line"
          >
            <summary className="cursor-pointer bg-subtle px-3 py-2 text-sm font-medium">
              {group.title} · {items.length} 项{" "}
              {pending ? `（${pending} 项待处理）` : ""}
            </summary>
            {items.map(({ item, state }) => (
              <div
                key={item.id}
                className="grid items-start gap-2 border-t border-line p-3 text-sm md:grid-cols-[1fr_2fr_1fr_auto]"
              >
                <strong className="break-words">{item.label}</strong>
                <textarea
                  key={item.version}
                  aria-label={item.label + "统一口径"}
                  className="w-full resize-y rounded border border-line bg-surface px-2 py-1 text-fg"
                  disabled={busy}
                  readOnly={
                    item.sourceKind === "credential" &&
                    item.sourceRef.note?.startsWith("资信库 · 员工")
                  }
                  rows={Math.min(
                    6,
                    Math.max(1, Math.ceil((item.value?.length ?? 0) / 18)),
                  )}
                  defaultValue={hasFactValue(item.value) ? item.value : ""}
                  placeholder="待补充"
                  onBlur={(e) => {
                    const value = e.currentTarget.value.trim();
                    if (value !== (hasFactValue(item.value) ? item.value : ""))
                      change(item, value, false);
                  }}
                />
                <details className="min-w-0 text-xs text-fg-muted">
                  <summary className="cursor-pointer">
                    {FACT_SOURCE_META[item.sourceKind].label}
                  </summary>
                  <p className="break-words">{item.sourceRef.note}</p>
                  {item.sourceRef.block && (
                    <SourceRef target={item.sourceRef.block} />
                  )}
                </details>
                <div className="flex flex-col gap-1">
                  {state === "待核实" ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => verify(item.id)}
                    >
                      核实 AI 值
                    </Button>
                  ) : (
                    <span
                      className={
                        state === "缺失" || state === "待复核"
                          ? "text-stale-fg"
                          : "text-fg-muted"
                      }
                    >
                      {state}
                    </span>
                  )}
                  {state === "已略过" &&
                    item.valueStrategy === "omit" &&
                    item.sourceKind !== "credential" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => change(item, "", false)}
                      >
                        恢复
                      </Button>
                    )}
                  {state === "缺失" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => change(item, "", true)}
                    >
                      不适用
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </details>
        );
      })}
    </div>
  );
}
