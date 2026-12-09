import { ChevronRight, ListTree, Target } from "lucide-react";
import { useMemo, useState } from "react";
import { StatusDot } from "../../components/Badge";
import { EmptyState } from "../../components/EmptyState";
import { SearchInput } from "../../components/Input";
import { PanelHeader } from "../../components/Panel";
import { Tooltip } from "../../components/Tooltip";
import { cn } from "../../lib/cn";
import { formatNumber } from "../../lib/format";
import type { OutlineNode, ScoreItem } from "../../queries/viewModels";
import { useWorkbenchUi } from "../../stores/workbench";
import { CONTENT_MODE_LABEL, NODE_STATUS_META } from "../shared/labels";
import { countLeaves, filterTree, flattenTree, totalWords } from "./outline";

type OutlineTreeProps = {
  nodes: OutlineNode[];
  scoreItems: ScoreItem[];
};

export function OutlineTree({ nodes, scoreItems }: OutlineTreeProps) {
  const [keyword, setKeyword] = useState("");
  const term = keyword.trim();
  const visible = useMemo(() => filterTree(nodes, term), [nodes, term]);
  const rowMeta = useMemo(
    () =>
      new Map(
        flattenTree(nodes).map(({ node, number }) => [
          node.id,
          { number, words: totalWords(node) },
        ]),
      ),
    [nodes],
  );
  const words = nodes.reduce((sum, node) => sum + totalWords(node), 0);
  const scoreById = useMemo(
    () => new Map(scoreItems.map((item) => [item.id, item])),
    [scoreItems],
  );

  return (
    <div className="flex h-full flex-col bg-surface">
      <PanelHeader
        title="目录"
        meta={
          nodes.length
            ? `${nodes.length} 章 · ${countLeaves(nodes)} 节 · ${formatNumber(words)} 字`
            : undefined
        }
      />
      {nodes.length === 0 ? (
        <EmptyState
          icon={ListTree}
          title="尚未生成目录"
          description="完成招标解析后，在「目录」步骤生成。"
          className="flex-1"
        />
      ) : (
        <>
          <div className="border-b border-line p-2">
            <SearchInput
              placeholder="搜索章节"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
          </div>
          <div
            role="tree"
            aria-label="目录树"
            className="min-h-0 flex-1 overflow-auto py-1"
          >
            {!visible.length && (
              <p className="px-3 py-2 text-sm text-fg-subtle">没有匹配的章节</p>
            )}
            {visible.map((node) => (
              <TreeRow
                key={node.id}
                node={node}
                depth={0}
                forceOpen={Boolean(term)}
                scoreById={scoreById}
                rowMeta={rowMeta}
              />
            ))}
          </div>
          <Legend />
        </>
      )}
    </div>
  );
}

type TreeRowProps = {
  node: OutlineNode;
  depth: number;
  forceOpen: boolean;
  scoreById: Map<string, ScoreItem>;
  rowMeta: ReadonlyMap<string, { number: string; words: number }>;
};

function TreeRow({ node, depth, forceOpen, scoreById, rowMeta }: TreeRowProps) {
  const [open, setOpen] = useState(true);
  const selected = useWorkbenchUi((state) => state.selectedNodeId === node.id);
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  const expanded = forceOpen || open;
  const hasChildren = Boolean(node.children?.length);
  const status = NODE_STATUS_META[node.status];
  const scores = (node.scoreItemIds ?? []).flatMap(
    (id) => scoreById.get(id) ?? [],
  );
  const meta = rowMeta.get(node.id);

  return (
    <div
      role="treeitem"
      aria-expanded={hasChildren ? expanded : undefined}
      aria-selected={selected}
    >
      <div
        onClick={() => selectNode(node.id)}
        className={cn(
          "group relative flex h-7 items-center gap-1.5 pr-2.5 text-sm",
          selected
            ? "bg-accent-soft text-accent-text"
            : "text-fg hover:bg-subtle",
        )}
        style={{ paddingLeft: 6 + depth * 16 }}
      >
        {selected && (
          <span className="absolute inset-y-0 left-0 w-0.5 bg-accent" />
        )}
        <button
          type="button"
          aria-label={expanded ? "折叠" : "展开"}
          onClick={(event) => {
            event.stopPropagation();
            setOpen(!open);
          }}
          className={cn(
            "flex size-4 items-center justify-center text-fg-subtle",
            !hasChildren && "invisible",
          )}
        >
          <ChevronRight
            className={cn(
              "size-3.5 transition-transform",
              expanded && "rotate-90",
            )}
          />
        </button>
        <span className="font-mono text-2xs text-fg-subtle tabular-nums">
          {meta?.number}
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            depth === 0 && "font-semibold",
          )}
        >
          {node.title}
        </span>
        {scores.length > 0 && (
          <Tooltip
            content={`响应评分项：${scores.map((item) => `${item.name}（${item.points} 分）`).join("、")}`}
          >
            <Target
              className="size-3.5 shrink-0 text-accent-text opacity-80"
              strokeWidth={1.75}
            />
          </Tooltip>
        )}
        {node.mode !== "ai" && (
          <span className="shrink-0 rounded-xs border border-line px-1 text-2xs text-fg-subtle">
            {CONTENT_MODE_LABEL[node.mode]}
          </span>
        )}
        <span className="w-10 shrink-0 text-right text-2xs text-fg-subtle tabular-nums">
          {meta?.words ? formatNumber(meta.words) : "—"}
        </span>
        <Tooltip content={status.label} side="right">
          <span className="flex size-3 shrink-0 items-center justify-center">
            <StatusDot tone={status.tone} />
          </span>
        </Tooltip>
      </div>
      {hasChildren && expanded && (
        <div role="group">
          {node.children!.map((child) => (
            <TreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              forceOpen={forceOpen}
              scoreById={scoreById}
              rowMeta={rowMeta}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-line bg-subtle px-3 py-2">
      {Object.values(NODE_STATUS_META).map((meta) => (
        <span
          key={meta.label}
          className="flex items-center gap-1 text-2xs text-fg-subtle"
        >
          <StatusDot tone={meta.tone} className="size-1.5" />
          {meta.label}
        </span>
      ))}
    </div>
  );
}
