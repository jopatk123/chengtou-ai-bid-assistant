import { useState } from "react";
import { PanelHeader } from "../../../../components/Panel";
import { SearchInput } from "../../../../components/Input";
import { useOutlineSelection } from "../../../../queries/outlineSelection";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import { useWorkbenchUi } from "../../../../stores/workbench";
import { outlineDraftKey, useOutlineDraftEdit } from "./outline-draft-editor";

export function DraftContents({
  projectId,
  scores,
  editing,
  onOpen,
}: {
  projectId: string;
  scores: NonNullable<WorkbenchSnapshot["technicalScores"]>;
  editing: boolean;
  onOpen: () => void;
}) {
  const query = useOutlineSelection(projectId, true, scores.analysisRevision);
  const edit = useOutlineDraftEdit(
    outlineDraftKey(
      projectId,
      scores.lockedVersion ?? undefined,
      scores.analysisRevision,
    ),
  );
  const chapters =
    edit?.request.chapters ?? query.data?.workspace?.chapters ?? [];
  const selected = useWorkbenchUi((s) => s.selectedNodeId);
  const select = useWorkbenchUi((s) => s.selectNode);
  const [filter, setFilter] = useState("");
  const rows = chapters.flatMap((chapter, i) => {
    const prefix = String(i + 1);
    return [
      { title: chapter.title, number: prefix, depth: 0, id: chapter.id },
      ...(chapter.sections ?? []).flatMap((s, j) => {
        const number = prefix + "." + (j + 1);
        return [
          {
            title: s.title,
            number,
            depth: 1,
            id: s.id ?? chapter.id + "." + j,
          },
          ...s.children.map((leaf, k) => ({
            title: leaf.title,
            number: number + "." + (k + 1),
            depth: 2,
            id: leaf.id ?? chapter.id + "." + j + "." + k,
          })),
        ];
      }),
    ];
  });
  const current =
    query.data?.confirmation &&
    !query.data.needsReview &&
    !query.data.workspace?.staleSections &&
    !edit;
  return (
    <div className="flex h-full flex-col bg-surface">
      <PanelHeader
        title={current ? "已确认目录" : "目录草稿"}
        meta={chapters.length + " 章"}
      />
      {rows.length ? (
        <>
          <div className="p-2">
            <SearchInput
              placeholder="搜索章节"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
          <nav
            aria-label="投标目录树"
            className="min-h-0 flex-1 overflow-auto px-2"
          >
            {rows
              .filter((row) => row.title.includes(filter.trim()))
              .map((row) => (
                <button
                  key={row.number}
                  type="button"
                  className={
                    "block w-full rounded py-2 text-left text-sm hover:bg-muted " +
                    (row.depth ? "text-fg-muted " : "font-semibold ") +
                    (row.id === selected
                      ? "bg-accent-soft text-accent-text"
                      : "")
                  }
                  style={{ paddingLeft: 8 + row.depth * 12 }}
                  onClick={() => {
                    select(row.id);
                    if (!editing) onOpen();
                  }}
                >
                  {row.number} {row.title}
                </button>
              ))}
          </nav>
        </>
      ) : (
        <p className="p-4 text-sm text-fg-muted">
          {query.isError
            ? "读取目录失败"
            : query.isPending
              ? "正在读取目录…"
              : "生成或选入章节后，在这里查看目录。"}
        </p>
      )}
    </div>
  );
}
