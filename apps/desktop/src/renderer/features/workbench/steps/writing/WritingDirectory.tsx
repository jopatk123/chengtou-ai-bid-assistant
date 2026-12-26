import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PanelHeader } from "../../../../components/Panel";
import { SearchInput } from "../../../../components/Input";
import { Button } from "../../../../components/Button";
import { useNavigation } from "../../../../stores/navigation";
import { writingWordCountOptions } from "../../../../queries/writingWordCount";
import {
  sectionBatchPreviewKey,
  sectionBatchKey,
} from "../../../../queries/sectionBatch";
import { sectionBlockerMessage } from "../../../../queries/sectionBlockers";
import { useWorkbench } from "../../../../queries/projects";

export function useWritingQueue(projectId: string, enabled = true) {
  const kind = useWorkbench(projectId).data?.tenderKind ?? "service";
  const counts = useQuery({ ...writingWordCountOptions(projectId), enabled });
  const preview = useQuery({
    queryKey: sectionBatchPreviewKey(projectId),
    queryFn: () => window.projects.readSectionBatchPreview(projectId),
    enabled,
    staleTime: 1000,
  });
  const batch = useQuery({
    queryKey: sectionBatchKey(projectId),
    queryFn: () => window.projects.readSectionBatch(projectId),
    enabled,
    staleTime: 1000,
  });
  const sections = counts.data?.sections ?? [];
  const byId = new Map(preview.data?.map((item) => [item.chapterId, item]));
  const latest = new Map(
    batch.data?.items.map((item) => [item.chapterId, item.status]),
  );
  const rows = sections.map((section) => {
    const item = byId.get(section.chapterId);
    const warning = item?.reviewReasons.join("、");
    const blocked =
      item?.reason && item.reason !== "plan_required"
        ? sectionBlockerMessage(item.reason, kind)
        : undefined;
    const task = latest.get(section.chapterId);
    const done = section.status === "counted";
    const status = item?.running
      ? "生成中"
      : section.status === "stale"
        ? "待复核"
        : done
          ? "已采用"
          : item?.hasCandidate
            ? warning
              ? "建议核对"
              : "待采用"
            : blocked
              ? "不可生成"
              : task === "failed"
                ? "生成失败"
                : task === "queued"
                  ? "排队中"
                  : "未写";
    return {
      ...section,
      done,
      statusText: status,
      reason: done ? undefined : warning || blocked,
    };
  });
  return { rows, counts, preview };
}

export function WritingDirectory({ projectId }: { projectId: string }) {
  const { route, navigate } = useNavigation();
  const { rows, counts } = useWritingQueue(projectId);
  const [term, setTerm] = useState("");
  const [pending, setPending] = useState(false);
  const visible = rows.filter(
    (row) =>
      (!pending || !row.done) &&
      (row.number + " " + row.title).includes(term.trim()),
  );
  const selected =
    route.name === "workbench" &&
    rows.some((row) => row.chapterId === route.chapterId)
      ? route.chapterId
      : rows[0]?.chapterId;
  return (
    <div className="flex h-full flex-col bg-surface">
      <PanelHeader
        title="写作目录"
        meta={rows.filter((row) => row.done).length + "/" + rows.length + " 节"}
        actions={
          <Button
            size="sm"
            aria-pressed={pending}
            onClick={() => setPending(!pending)}
          >
            {pending ? "显示全部" : "只看待办"}
          </Button>
        }
      />
      <div className="p-2">
        <SearchInput
          placeholder="搜索章节"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </div>
      <nav
        aria-label="写作小节"
        className="min-h-0 flex-1 overflow-y-auto px-2"
      >
        {visible.map((row) => (
          <button
            type="button"
            key={row.chapterId}
            aria-current={selected === row.chapterId ? "true" : undefined}
            title={row.reason || row.title}
            className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-subtle aria-current:bg-accent-soft aria-current:text-accent-text"
            onClick={() =>
              navigate({
                name: "workbench",
                projectId,
                step: "writing",
                chapterId: row.chapterId,
              })
            }
          >
            <span className="min-w-0 flex-1 truncate">
              {row.number} {row.title}
            </span>
            <span
              className={
                "text-xs " +
                (row.reason || row.statusText === "待复核"
                  ? "text-stale-fg"
                  : "text-fg-muted")
              }
            >
              {row.statusText}
            </span>
          </button>
        ))}
        {!visible.length && (
          <p className="p-2 text-xs text-fg-muted">
            {counts.isError
              ? "读取目录失败"
              : counts.isPending
                ? "正在读取目录…"
                : "没有匹配的小节"}
          </p>
        )}
      </nav>
    </div>
  );
}
