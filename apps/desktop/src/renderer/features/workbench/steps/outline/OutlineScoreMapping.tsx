import type {
  OutlineScoreDecision,
  OutlineScoreMappings,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, useEffect, useCallback } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { refreshOutlineSelection } from "../../../../queries/outlineSelection";
import type { ScoreItem } from "../../../../queries/viewModels";
import { participatesInScores } from "./outline-chapters";
import { ScoreList } from "../../ScoreList";

export function OutlineScoreMapping({
  projectId,
  analysisRevision,
  items,
  onPending,
  locked,
}: {
  onPending: (pending: boolean) => void;
  locked: boolean;
  projectId: string;
  analysisRevision?: string;
  items: ScoreItem[];
}) {
  const queryKey = [
    "outlineScoreMappings",
    projectId,
    analysisRevision,
  ] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => window.projects.readOutlineScoreMappings(projectId),
    refetchOnMount: "always",
  });
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: ({
      scoreId,
      basisKey,
      decision,
    }: {
      scoreId: string;
      basisKey: string;
      decision: OutlineScoreDecision | null;
    }) =>
      window.projects.saveOutlineScoreMapping(projectId, {
        scoreId,
        basisKey,
        decision,
      }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey }),
        refreshOutlineSelection(client, projectId),
      ]),
  });
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [all, setAll] = useState(false);
  const mark = useCallback(
    (id: string, changed: boolean) =>
      setDirty((old) => {
        if (old.has(id) === changed) return old;
        const next = new Set(old);
        if (changed) next.add(id);
        else next.delete(id);
        return next;
      }),
    [],
  );
  useEffect(() => {
    onPending(save.isPending || dirty.size > 0);
    return () => onPending(false);
  }, [save.isPending, dirty, onPending]);
  const data = query.isError ? null : query.data;
  const decisions = new Map(data?.items.map((item) => [item.scoreId, item]));
  const covered =
    data?.items.filter((item) => item.status === "mapped").length ?? 0;
  const points = items.reduce(
    (sum, s) => sum + (decisions.get(s.id)?.status === "mapped" ? s.points : 0),
    0,
  );
  const exempt =
    data?.items.filter((item) => item.status === "not_applicable").length ?? 0;
  const pending = (data?.items.length ?? 0) - covered - exempt;

  return (
    <div className="space-y-3">
      {query.isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          无法读取评分映射。
          <Button size="sm" onClick={() => void query.refetch()}>
            重试读取映射
          </Button>
        </div>
      ) : query.isPending ? (
        <p role="status">正在读取评分映射…</p>
      ) : data ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-subtle p-3 text-xs"
        >
          <Badge tone="done">已覆盖 {covered} 项</Badge>
          <Badge tone={pending ? "stale" : "done"}>待处理 {pending} 项</Badge>
          <span className="text-fg-muted">
            不适用 {exempt} 项 · 共 {data.items.length} 项 · 已关联{" "}
            {Number(points.toFixed(2))} 分
          </span>
        </div>
      ) : (
        <p className="text-fg-muted">请先生成目录或从招标原文选章。</p>
      )}
      {data && (
        <Button
          size="sm"
          variant="ghost"
          disabled={dirty.size > 0 || save.isPending}
          onClick={() => setAll(!all)}
        >
          {all ? "仅看待处理" : "查看全部评分依据"}
        </Button>
      )}
      <ScoreList
        items={items.filter((item) => {
          const entry = decisions.get(item.id);
          return (
            all ||
            dirty.has(item.id) ||
            entry?.status === "chapter_excluded" ||
            entry?.status === "unmapped"
          );
        })}
        outline={[]}
        renderMapping={(item) => {
          const existing = decisions.get(item.id);
          return data && existing ? (
            <MappingRow
              key={JSON.stringify([data.basisKey, existing.decision])}
              chapters={data.chapters}
              itemName={item.name}
              entry={existing}
              busy={save.isPending || locked}
              mark={mark}
              error={save.isError && save.variables?.scoreId === item.id}
              onEdit={() => {
                if (save.isError) save.reset();
              }}
              onSave={(decision) =>
                save.mutate({
                  scoreId: item.id,
                  basisKey: data.basisKey,
                  decision,
                })
              }
            />
          ) : null;
        }}
      />
    </div>
  );
}

const statusLabels = {
  mapped: "已映射",
  unmapped: "未映射",
  not_applicable: "不适用",
  chapter_excluded: "原章节已移出选章",
} as const;

function MappingRow({
  chapters,
  itemName,
  entry,
  busy,
  error,
  onEdit,
  onSave,
  mark,
}: {
  mark: (id: string, changed: boolean) => void;
  chapters: OutlineScoreMappings["chapters"];
  itemName: string;
  entry: OutlineScoreMappings["items"][number];
  busy: boolean;
  error: boolean;
  onEdit: () => void;
  onSave: (decision: OutlineScoreDecision | null) => void;
}) {
  const mappedId =
    entry.decision?.kind === "chapter" ? entry.decision.chapterId : null;
  const excludedLabel = chapters.some((chapter) => chapter.id === mappedId)
    ? "原章节属性不接受技术评分"
    : statusLabels.chapter_excluded;
  const base =
    entry.status === "chapter_excluded"
      ? "excluded"
      : entry.decision?.kind === "chapter"
        ? `chapter:${entry.decision.chapterId}`
        : (entry.decision?.kind ?? "");
  const baseReason =
    entry.decision?.kind === "not_applicable" ? entry.decision.reason : "";
  const [choice, setChoice] = useState(base);
  const [reason, setReason] = useState(baseReason);
  const reasonId = useId();
  const undoId = useId();
  const changed =
    choice !== base ||
    (choice === "not_applicable" && reason.trim() !== baseReason);

  useEffect(() => {
    mark(entry.scoreId, changed);
    return () => mark(entry.scoreId, false);
  }, [entry.scoreId, changed, mark]);
  return (
    <form
      className="mt-2 space-y-2 rounded-md border border-line bg-surface p-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !changed || choice === "excluded") return;
        const trimmedReason = reason.trim();
        if (choice === "not_applicable" && !trimmedReason) return;
        onSave(
          choice === "not_applicable"
            ? { kind: "not_applicable", reason: trimmedReason }
            : choice.startsWith("chapter:")
              ? { kind: "chapter", chapterId: choice.slice("chapter:".length) }
              : null,
        );
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
          主响应章节
          <select
            aria-label={`${itemName}的主响应章节`}
            className="min-w-0 max-w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-fg"
            disabled={busy}
            value={choice}
            onChange={(event) => {
              onEdit();
              const value = event.currentTarget.value;
              setChoice(value);
              if (value !== base && value !== "not_applicable")
                onSave(
                  value
                    ? {
                        kind: "chapter",
                        chapterId: value.slice("chapter:".length),
                      }
                    : null,
                );
            }}
          >
            <option value="">未映射</option>
            {base === "excluded" && (
              <option value="excluded" disabled>
                {excludedLabel}
              </option>
            )}
            {chapters.map((chapter) => (
              <option
                key={chapter.id}
                value={`chapter:${chapter.id}`}
                disabled={!participatesInScores(chapter.attribute)}
              >
                {chapter.title}
                {!participatesInScores(chapter.attribute) &&
                  "（不接受技术评分）"}
              </option>
            ))}
            <option value="not_applicable">不适用</option>
          </select>
        </label>
        <Badge
          tone={
            entry.status === "mapped" || entry.status === "not_applicable"
              ? "done"
              : "stale"
          }
        >
          {entry.status === "chapter_excluded"
            ? excludedLabel
            : statusLabels[entry.status]}
        </Badge>
        {error && (
          <Button type="submit" size="sm" disabled={busy || !changed}>
            重试保存
          </Button>
        )}
        {changed && (
          <Button
            size="sm"
            id={undoId}
            disabled={busy}
            onClick={() => {
              setChoice(base);
              setReason(baseReason);
              onEdit();
            }}
          >
            撤销修改
          </Button>
        )}
      </div>
      {choice === "not_applicable" && (
        <div className="grid gap-1 text-xs">
          <label htmlFor={reasonId}>不适用理由</label>
          <textarea
            id={reasonId}
            className="w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-sm"
            rows={2}
            value={reason}
            disabled={busy}
            required
            onBlur={(event) => {
              if (
                changed &&
                !busy &&
                !error &&
                reason.trim() &&
                event.relatedTarget?.id !== undoId
              )
                onSave({ kind: "not_applicable", reason: reason.trim() });
            }}
            onChange={(event) => {
              onEdit();
              setReason(event.currentTarget.value);
            }}
          />
        </div>
      )}
      {changed && !error && (
        <p className="text-xs text-fg-muted">
          {busy
            ? "正在保存…"
            : choice === "not_applicable"
              ? "填写理由，离开输入框时自动保存"
              : "变更尚未保存"}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-stale-fg">
          映射未保存。请核对当前选章与解析确认状态后重试。
        </p>
      )}
    </form>
  );
}
