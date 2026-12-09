import { Check, ChevronRight, PencilLine, Plus, Target } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Badge, StatusDot } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { Tooltip } from "../../../../components/Tooltip";
import { cn } from "../../../../lib/cn";
import { formatNumber } from "../../../../lib/format";
import type { OutlineNode, ScoreItem } from "../../../../queries/viewModels";
import { useWorkbenchUi } from "../../../../stores/workbench";
import {
  CHAPTER_ATTRIBUTE_LABEL,
  CONTENT_MODE_LABEL,
  NODE_STATUS_META,
  notYet,
} from "../../../shared/labels";
import {
  flattenTree,
  totalTargetWords,
  totalWords,
  type FlatNode,
} from "../../outline";

type OutlineEditorProps = {
  nodes: OutlineNode[];
  scoreItems: ScoreItem[];
};

export function OutlineEditor({ nodes, scoreItems }: OutlineEditorProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(() => flattenTree(nodes, collapsed), [nodes, collapsed]);
  const scoreById = useMemo(
    () => new Map(scoreItems.map((item) => [item.id, item])),
    [scoreItems],
  );
  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Section
      title="目录编辑"
      description="编号按树顺序计算；改名、排序不改变节点 ID。勾选的一级章节进入本次投标。"
      actions={
        <Button size="sm" icon={Plus} unavailable={notYet("M1-03-06")}>
          新增章节
        </Button>
      }
      flush
    >
      <table className="w-full table-fixed border-collapse text-sm">
        <thead className="bg-subtle text-xs text-fg-muted">
          <tr className="h-8 border-b border-line text-left">
            <th className="w-9 px-2 font-medium">
              <span className="sr-only">拟导出</span>
            </th>
            <th className="px-2 font-medium">章节</th>
            <th className="w-20 px-2 font-medium">内容模式</th>
            <th className="w-26 px-2 text-right font-medium">字数 / 目标</th>
            <th className="w-12 px-2 text-right font-medium">评分</th>
            <th className="w-18 px-2 font-medium">状态</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <EditorRow
              key={row.node.id}
              row={row}
              open={!collapsed.has(row.node.id)}
              onToggle={() => toggle(row.node.id)}
              scores={(row.node.scoreItemIds ?? []).flatMap(
                (id) => scoreById.get(id) ?? [],
              )}
            />
          ))}
        </tbody>
      </table>
    </Section>
  );
}

type EditorRowProps = {
  row: FlatNode;
  open: boolean;
  onToggle: () => void;
  scores: ScoreItem[];
};

function EditorRow({ row, open, onToggle, scores }: EditorRowProps) {
  const { node, number, depth, included } = row;
  const selected = useWorkbenchUi((state) => state.selectedNodeId === node.id);
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  const status = NODE_STATUS_META[node.status];
  const words = totalWords(node);
  const target = totalTargetWords(node);
  const top = depth === 0;
  const points = scores.reduce((sum, item) => sum + item.points, 0);
  const rowRef = useRef<HTMLTableRowElement>(null);
  const detailRef = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (!selected) return;
    detailRef.current?.scrollIntoView({ block: "nearest" });
    rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <Fragment>
      <tr
        ref={rowRef}
        onClick={() => selectNode(node.id)}
        aria-selected={selected}
        className={cn(
          "h-8 border-b border-line last:border-b-0",
          selected ? "bg-accent-soft" : "hover:bg-subtle",
          !included && "text-fg-subtle",
        )}
      >
        <td className="px-2">
          {top && (
            <Tooltip content={notYet("M1-03-07")}>
              <span
                role="checkbox"
                aria-checked={included}
                aria-disabled
                aria-label={`${node.title}拟导出`}
                className={cn(
                  "flex size-3.5 items-center justify-center rounded-xs border",
                  included
                    ? "border-accent bg-accent text-fg-on-accent"
                    : "border-line-strong bg-surface",
                )}
              >
                {included && <Check className="size-3" strokeWidth={3} />}
              </span>
            </Tooltip>
          )}
        </td>
        <td className="px-2">
          <div
            className="flex min-w-0 items-center gap-1.5"
            style={{ paddingLeft: depth * 18 }}
          >
            <button
              type="button"
              aria-label={open ? "折叠" : "展开"}
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
              className={cn(
                "flex size-4 shrink-0 items-center justify-center text-fg-subtle",
                !node.children?.length && "invisible",
              )}
            >
              <ChevronRight
                className={cn(
                  "size-3.5 transition-transform",
                  open && "rotate-90",
                )}
              />
            </button>
            <span className="shrink-0 font-mono text-2xs text-fg-subtle tabular-nums">
              {number}
            </span>
            <span
              className={cn(
                "min-w-0 truncate",
                top && "font-semibold",
                selected ? "text-accent-text" : included && "text-fg",
              )}
            >
              {node.title}
            </span>
            {node.attribute && (
              <span className="shrink-0 rounded-xs border border-line px-1 text-2xs text-fg-subtle">
                {CHAPTER_ATTRIBUTE_LABEL[node.attribute]}
              </span>
            )}
            {top && !included && (
              <span className="shrink-0 rounded-xs bg-muted px-1 text-2xs text-fg-subtle">
                不导出
              </span>
            )}
          </div>
        </td>
        <td className="truncate px-2 text-xs text-fg-muted">
          {CONTENT_MODE_LABEL[node.mode]}
        </td>
        <td className="px-2 text-right text-xs whitespace-nowrap tabular-nums">
          <span className={included ? "text-fg" : undefined}>
            {words ? formatNumber(words) : "—"}
          </span>
          <span className="text-fg-subtle">
            {" / "}
            {target ? formatNumber(target) : "—"}
          </span>
        </td>
        <td className="px-2 text-right">
          {points > 0 && (
            <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-text tabular-nums">
              <Target className="size-3" strokeWidth={2} />
              {points}
            </span>
          )}
        </td>
        <td className="px-2">
          <span className="flex items-center gap-1.5 text-xs text-fg-muted">
            <StatusDot tone={status.tone} />
            {status.label}
          </span>
        </td>
      </tr>
      {selected && (
        <tr ref={detailRef} className="border-b border-line bg-accent-soft/40">
          <td />
          <td colSpan={5} className="px-2 pt-1 pb-3">
            <div
              className="flex items-start gap-3"
              style={{ paddingLeft: depth * 18 + 22 }}
            >
              <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                <p className="selectable text-fg-muted">
                  <span className="mr-2 text-fg-subtle">写作要求</span>
                  {node.requirement ?? "未填写，写作时按评分项和目录推断"}
                </p>
                {scores.length > 0 && (
                  <p className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-fg-subtle">响应评分项</span>
                    {scores.map((item) => (
                      <Badge key={item.id} tone="accent">
                        {item.name} · {item.points} 分
                      </Badge>
                    ))}
                  </p>
                )}
              </div>
              <Button
                size="sm"
                icon={PencilLine}
                unavailable={notYet("M1-03-06")}
              >
                编辑节点
              </Button>
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}
