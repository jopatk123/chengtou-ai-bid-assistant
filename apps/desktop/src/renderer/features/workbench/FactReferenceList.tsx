import { BookOpenCheck } from "lucide-react";
import { useMemo } from "react";
import { Badge } from "../../components/Badge";
import { EmptyState } from "../../components/EmptyState";
import { useFacts } from "../../queries/facts";
import type { OutlineNode } from "../../queries/viewModels";
import { useWorkbenchUi } from "../../stores/workbench";
import { FACT_SOURCE_META } from "../shared/labels";
import { FactValue } from "./FactValue";
import { findNode, flattenTree, numberedTitles } from "./outline";

/** 参考区「项目事实」：选中章节时只列它及子节点引用的事实。 */
export function FactReferenceList({
  projectId,
  outline,
}: {
  projectId: string;
  outline: OutlineNode[];
}) {
  const { data: sheet } = useFacts(projectId);
  const selectedId = useWorkbenchUi((state) => state.selectedNodeId);
  const scope = useMemo(() => {
    const node = findNode(outline, selectedId);
    if (!node) return undefined;
    return new Set(flattenTree([node]).map((row) => row.node.id));
  }, [outline, selectedId]);

  if (!sheet) {
    return (
      <EmptyState
        icon={BookOpenCheck}
        title="尚无项目事实"
        description="在「项目事实」步骤起草并确认后，这里按章节列出引用的事实。"
      />
    );
  }
  const items = scope
    ? sheet.items.filter((item) =>
        item.referencedBy.some((id) => scope.has(id)),
      )
    : sheet.items;
  const title = selectedId
    ? numberedTitles(outline).get(selectedId)
    : undefined;

  return (
    <div>
      <p className="border-b border-line bg-subtle px-3 py-1.5 text-xs text-fg-muted">
        {title ? (
          <>
            <span className="font-medium text-fg">{title}</span> 引用{" "}
            {items.length} 条
          </>
        ) : (
          `全部事实 ${items.length} 条 · 选中章节后只显示它引用的事实`
        )}
      </p>
      {items.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-fg-subtle">
          该章节没有引用事实。
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((fact) => (
            <li key={fact.id} className="px-3 py-2.5">
              <div className="mb-1 flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg-muted">
                  {fact.name}
                </span>
                <Badge tone={FACT_SOURCE_META[fact.source].tone}>
                  {FACT_SOURCE_META[fact.source].label}
                </Badge>
              </div>
              <FactValue
                fact={fact}
                className="text-sm leading-relaxed text-fg"
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
