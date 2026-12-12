import { FileText } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { EmptyState } from "../../components/EmptyState";
import { SearchInput } from "../../components/Input";
import { cn } from "../../lib/cn";
import { formatNumber } from "../../lib/format";
import type { SourceBlock, SourceFile } from "../../queries/viewModels";
import { useWorkbenchUi } from "../../stores/workbench";

export function SourceViewer({ files }: { files: SourceFile[] }) {
  const readable: Pick<
    SourceFile,
    "id" | "name" | "blocks" | "blockCount" | "generation"
  >[] = files.filter((file) => file.status === "converted");
  const revealed = useWorkbenchUi((state) => state.revealed);
  // 旧代次的引用使用解析时冻结的原文块，避免同一块号指向新版文本。
  let targetId = revealed?.fileId;
  if (
    revealed?.block &&
    revealed.generation !==
      readable.find((file) => file.id === revealed.fileId)?.generation
  ) {
    targetId = `${revealed.fileId}@${revealed.generation}`;
    readable.push({
      id: targetId,
      name: revealed.label,
      blocks: [revealed.block],
      blockCount: 1,
      generation: revealed.generation,
    });
  }
  const [fileId, setFileId] = useState<string | undefined>(readable[0]?.id);
  const [keyword, setKeyword] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!revealed) return;
    setFileId(targetId);
    setKeyword("");
    const frame = requestAnimationFrame(() => {
      const selector =
        `[data-ordinal="${revealed.ordinal}"]` +
        (revealed.row ? ` [data-row="${revealed.row}"]` : "");
      listRef.current
        ?.querySelector(selector)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [revealed, targetId]);

  const file = readable.find((item) => item.id === fileId) ?? readable[0];
  if (!file) {
    return (
      <EmptyState
        icon={FileText}
        title="暂无可查看的原文"
        description="导入并转换招标文件后，可在这里按块号查看和搜索原文。"
      />
    );
  }

  const term = keyword.trim();
  const blocks = term
    ? file.blocks.filter((block) => block.text.includes(term))
    : file.blocks;
  const highlight = targetId === file.id ? revealed?.ordinal : undefined;

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 border-b border-line p-2">
        <div className="flex flex-wrap gap-1">
          {readable.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFileId(item.id)}
              title={item.name}
              className={cn(
                "max-w-40 truncate rounded-sm border px-2 py-0.5 text-xs",
                item.id === file.id
                  ? "border-accent bg-accent-soft font-medium text-accent-text"
                  : "border-line text-fg-muted hover:bg-subtle",
              )}
            >
              {item.name}
            </button>
          ))}
        </div>
        <SearchInput
          placeholder="按关键词搜索原文"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
        />
      </div>
      <div
        ref={listRef}
        className="selectable min-h-0 flex-1 overflow-auto py-2"
      >
        {blocks.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-fg-subtle">
            {term ? "没有匹配的原文块" : "该文件的原文预览为空"}
          </p>
        ) : (
          blocks.map((block) => (
            <BlockRow
              key={block.ordinal}
              block={block}
              highlighted={block.ordinal === highlight}
              activeRow={
                block.ordinal === highlight ? revealed?.row : undefined
              }
            />
          ))
        )}
      </div>
      <div className="border-t border-line bg-subtle px-3 py-1.5 text-2xs text-fg-subtle">
        {file.name} · 共 {formatNumber(file.blockCount)} 块
      </div>
    </div>
  );
}

function BlockRow({
  block,
  highlighted,
  activeRow,
}: {
  block: SourceBlock;
  highlighted: boolean;
  activeRow?: number;
}) {
  return (
    <div
      data-ordinal={block.ordinal}
      className={cn(
        "flex gap-2 border-l-2 py-1 pr-3 pl-1.5 transition-colors",
        highlighted ? "border-accent bg-accent-soft" : "border-transparent",
      )}
    >
      <span
        className="w-9 shrink-0 pt-0.5 text-right font-mono text-2xs text-fg-subtle tabular-nums"
        title={
          block.page
            ? `块 ${block.ordinal} · 第 ${block.page}${block.pageEnd ? "–" + block.pageEnd : ""} 页`
            : undefined
        }
      >
        {block.ordinal}
        {block.page ? (
          <span className="mt-0.5 block opacity-70">
            {block.page}
            {block.pageEnd ? "–" + block.pageEnd : ""}页
          </span>
        ) : null}
      </span>
      <div className="min-w-0 flex-1">
        {block.kind === "heading" ? (
          <p
            className={cn(
              "font-semibold text-fg",
              block.level === 1 ? "text-md" : "text-base",
            )}
          >
            {block.text}
          </p>
        ) : block.kind === "table" ? (
          <BlockTable
            activeRow={activeRow}
            rows={
              block.rows ??
              block.text.split("\n").map((line) => line.split("|"))
            }
          />
        ) : (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg-muted">
            {block.text}
          </p>
        )}
      </div>
    </div>
  );
}

function BlockTable({
  rows: [head = [], ...rows],
  activeRow,
}: {
  rows: string[][];
  activeRow?: number;
}) {
  return (
    <table className="w-full border-collapse text-xs">
      <thead>
        <tr
          data-row={1}
          aria-current={activeRow === 1 ? true : undefined}
          className={
            activeRow === 1 ? "font-semibold outline outline-accent" : undefined
          }
        >
          {head.map((cell, index) => (
            <th
              key={index}
              className="border border-line bg-subtle px-1.5 py-1 text-left font-medium text-fg"
            >
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr
            key={index}
            data-row={index + 2}
            aria-current={activeRow === index + 2 ? true : undefined}
            className={
              activeRow === index + 2
                ? "font-semibold outline outline-accent"
                : undefined
            }
          >
            {row.map((cell, index) => (
              <td
                key={index}
                className="border border-line px-1.5 py-1 text-fg-muted"
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
