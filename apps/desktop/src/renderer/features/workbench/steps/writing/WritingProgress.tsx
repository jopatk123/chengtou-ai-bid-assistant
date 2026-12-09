import { StatusDot } from "../../../../components/Badge";
import { Section } from "../../../../components/Panel";
import { cn } from "../../../../lib/cn";
import { formatNumber } from "../../../../lib/format";
import type { OutlineNode } from "../../../../queries/viewModels";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { CONTENT_MODE_LABEL, NODE_STATUS_META } from "../../../shared/labels";
import { flattenTree, totalTargetWords, totalWords } from "../../outline";

/** 未选中小节时的写作总览：按章列出小节进度，点击进入该节。 */
export function WritingProgress({
  outline,
  rootId,
}: {
  outline: OutlineNode[];
  rootId?: string;
}) {
  const selectNode = useWorkbenchUi((state) => state.selectNode);
  const chapters = outline.filter(
    (node) => node.included !== false && (!rootId || node.id === rootId),
  );
  const rows = flattenTree(outline);
  return (
    <div className="space-y-4 p-5">
      <p className="text-sm text-fg-muted">
        在左侧目录或下表中选择一个小节，查看和编辑正文。
      </p>
      {chapters.map((chapter) => {
        const number = `${outline.indexOf(chapter) + 1}`;
        const leaves = rows.filter(
          (row) => !row.node.children && row.number.startsWith(`${number}.`),
        );
        const words = totalWords(chapter);
        const target = totalTargetWords(chapter);
        return (
          <Section
            key={chapter.id}
            title={`${number} ${chapter.title}`}
            actions={
              <span className="text-xs text-fg-subtle tabular-nums">
                {formatNumber(words)} / {formatNumber(target)} 字
              </span>
            }
            flush
          >
            {leaves.length === 0 ? (
              <p className="px-4 py-3 text-sm text-fg-subtle">
                {CONTENT_MODE_LABEL[chapter.mode]}，无子节。
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {leaves.map(({ node, number: sub }) => {
                  const status = NODE_STATUS_META[node.status];
                  const progress =
                    node.targetWords && node.words
                      ? Math.min(node.words / node.targetWords, 1)
                      : 0;
                  return (
                    <li key={node.id}>
                      <button
                        type="button"
                        onClick={() => selectNode(node.id)}
                        className="flex h-9 w-full items-center gap-3 px-4 text-left text-sm hover:bg-subtle"
                      >
                        <span className="w-10 font-mono text-2xs text-fg-subtle">
                          {sub}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-fg">
                          {node.title}
                        </span>
                        <span className="h-1 w-24 overflow-hidden rounded-full bg-muted">
                          <span
                            className={cn(
                              "block h-full rounded-full",
                              node.status === "stale"
                                ? "bg-stale-fg"
                                : "bg-accent",
                            )}
                            style={{ width: `${progress * 100}%` }}
                          />
                        </span>
                        <span className="w-24 text-right text-xs text-fg-subtle tabular-nums">
                          {node.words ? formatNumber(node.words) : "—"}
                          {node.targetWords
                            ? ` / ${formatNumber(node.targetWords)}`
                            : ""}
                        </span>
                        <span className="flex w-16 items-center gap-1.5 text-xs text-fg-muted">
                          <StatusDot tone={status.tone} />
                          {status.label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
        );
      })}
    </div>
  );
}
