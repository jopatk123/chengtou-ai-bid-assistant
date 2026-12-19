import type { BusinessFieldValue } from "@chengtou/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queueFor, queues, relatedFields, type Queue } from "./business-review";
import { SkipForward } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { DataTable, type Column } from "../../../../components/DataTable";
import { Dialog } from "../../../../components/Dialog";
import { Field, Input } from "../../../../components/Input";
import { businessFillOptions } from "../../../../queries/businessFill";
import {
  BusinessFieldValueDialog,
  type BusinessEditableField,
} from "./BusinessFieldValueDialog";

type Props = {
  projectId: string;
  demo: boolean;
  onChanged: () => Promise<unknown> | void;
};

const STATUS_LABEL: Record<string, string> = {
  pending: "待处理",
  filled: "已填",
  unresolved: "无法确定",
  na: "不适用",
  stale: "待复核",
};
const SOURCE_LABEL: Record<string, string> = {
  user: "人工",
  credential: "资信库",
  tender: "招标文件",
  fact: "项目事实",
  ai: "AI 候选",
  rule: "规则",
};

/** 商务审核（M2-02-04）：按章分页，左侧逐章统计，人工只处理待处理项。 */
export function BusinessReviewPanel({ projectId, demo, onChanged }: Props) {
  const client = useQueryClient();
  const options = businessFillOptions(projectId);
  const state = useQuery({
    ...options,
    refetchInterval: (query) =>
      query.state.data?.latest?.status === "running" ? 500 : false,
  });
  const [view, setView] = useState<Queue | "全部待办" | "按章">("全部待办");
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [editing, setEditing] = useState<BusinessEditableField | null>(null);
  const [naField, setNaField] = useState<BusinessFieldValue | null>(null);
  const [naReason, setNaReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = async () => {
    await client.invalidateQueries({ queryKey: options.queryKey });
    await onChanged();
  };

  async function act(call: () => Promise<unknown>, close: () => void) {
    setBusy(true);
    setError("");
    try {
      await call();
      await refresh();
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败，请重试。");
    } finally {
      setBusy(false);
    }
  }

  const data = state.data;
  const chapters = data?.chapters ?? [];
  // 默认停在第一个还有待处理字段的章节，省一次人工翻页。
  const selected =
    chapters.find((chapter) => chapter.id === chapterId) ??
    chapters.find((chapter) => chapter.pending > 0) ??
    chapters[0];
  const values = data?.values ?? [];
  const labels = new Map(chapters.map((c) => [c.id, c.title]));
  const reasons = new Map(
    data?.manual.map((item) => [item.fieldId, item.reason]),
  );
  const fields = values.filter((field) =>
    view === "按章"
      ? field.chapterId === selected?.id
      : view === "全部待办"
        ? !!queueFor(field)
        : queueFor(field) === view,
  );
  const group = values.find(
    (field) => field.fieldId === editing?.id,
  )?.sharedGroupKey;
  const peers = relatedFields(values, editing?.id ?? "").map((field) => ({
    id: field.fieldId,
    title: labels.get(field.chapterId) ?? field.name,
    value: field.value,
  }));

  const pendingChapters = chapters.filter((chapter) => chapter.pending > 0);

  const nextPending = () => {
    setView("按章");
    const index = chapters.findIndex((chapter) => chapter.id === selected?.id);
    for (let step = 1; step <= chapters.length; step++) {
      const chapter = chapters[(index + step) % chapters.length];
      if (chapter.pending > 0) {
        setChapterId(chapter.id);
        return;
      }
    }
  };

  const columns: Column<BusinessFieldValue>[] = [
    {
      key: "name",
      header: "字段",
      width: "w-40",
      render: (field) => (
        <span className="block break-words" title={field.name}>
          {field.name}
          {field.signature ? " · 签章位" : ""}
          {view !== "按章" && (
            <span className="block text-xs text-fg-muted">
              {labels.get(field.chapterId)}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "value",
      header: "值 / 原因",
      render: (field) =>
        field.value ? (
          <span className="text-fg">{field.value}</span>
        ) : (
          <span className="text-fg-subtle">
            {field.naReason
              ? `不适用：${field.naReason}`
              : (field.unresolvedReason ?? reasons.get(field.fieldId) ?? "—")}
          </span>
        ),
    },
    {
      key: "source",
      header: "来源",
      width: "w-24",
      render: (field) =>
        field.source ? (SOURCE_LABEL[field.source] ?? field.source) : "—",
    },
    {
      key: "status",
      header: "状态",
      width: "w-24",
      render: (field) =>
        field.needsReview ? (
          <Badge tone="stale">待复核</Badge>
        ) : (
          <Badge tone={field.status === "filled" ? "done" : "neutral"}>
            {STATUS_LABEL[field.status] ?? field.status}
          </Badge>
        ),
    },
    {
      key: "actions",
      header: "操作",
      width: "w-48",
      render: (field) => (
        <div className="flex flex-wrap gap-1">
          {!field.clauseText &&
            field.source === "ai" &&
            field.value &&
            !field.needsReview && (
              <Button
                size="sm"
                disabled={busy || demo}
                onClick={() =>
                  void act(
                    () =>
                      window.projects.setBusinessFieldValue(
                        projectId,
                        field.fieldId,
                        field.value!,
                      ),
                    () => {},
                  )
                }
              >
                采纳
              </Button>
            )}
          {field.needsReview && (
            <Button
              size="sm"
              variant="primary"
              disabled={busy || demo}
              unavailable={demo ? "演示模式仅供预览" : undefined}
              onClick={() =>
                void act(
                  () =>
                    window.projects.reviewBusinessField(
                      projectId,
                      field.fieldId,
                    ),
                  () => {},
                )
              }
            >
              已复核
            </Button>
          )}
          <Button
            size="sm"
            disabled={busy || demo || field.status === "na"}
            unavailable={demo ? "演示模式仅供预览" : undefined}
            onClick={() =>
              setEditing({
                id: field.fieldId,
                name: field.name,
                clauseText: field.clauseText,
                allowCredential:
                  !field.clauseText &&
                  field.kind === "text" &&
                  !field.signature,
                value: field.value,
              })
            }
          >
            {field.clauseText ? "对照核实" : "改值"}
          </Button>
          <Button
            size="sm"
            disabled={busy || demo || !field.value}
            unavailable={demo ? "演示模式仅供预览" : undefined}
            onClick={() =>
              void act(
                () =>
                  window.projects.setBusinessFieldValue(
                    projectId,
                    field.fieldId,
                    null,
                  ),
                () => {},
              )
            }
          >
            清空
          </Button>
          <Button
            size="sm"
            disabled={busy || demo}
            unavailable={demo ? "演示模式仅供预览" : undefined}
            onClick={() => {
              setError("");
              if (field.status === "na") {
                void act(
                  () =>
                    window.projects.setBusinessFieldNa(
                      projectId,
                      field.fieldId,
                      null,
                    ),
                  () => {},
                );
              } else {
                setNaField(field);
                setNaReason("");
              }
            }}
          >
            {field.status === "na" ? "撤销不适用" : "标不适用"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3 rounded-md border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-fg">商务审核</span>
        <Badge tone="neutral" dot>
          {chapters.length} 章 · 待处理 {pendingChapters.length} 章
        </Badge>
        {Boolean(data?.reviewFieldIds?.length) && (
          <Badge tone="stale" dot>
            待复核 {data?.reviewFieldIds?.length} 项
          </Badge>
        )}
        <Button
          size="sm"
          icon={SkipForward}
          disabled={!pendingChapters.length}
          onClick={nextPending}
        >
          下一个待处理
        </Button>
        {error && (
          <div role="alert" className="text-sm text-failed-fg">
            {error}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1">
        {(["全部待办", ...queues, "按章"] as const).map((label) => (
          <Button
            key={label}
            size="sm"
            aria-pressed={view === label}
            variant={view === label ? "primary" : undefined}
            onClick={() => setView(label)}
          >
            {label}
            {label === "按章"
              ? ""
              : " " +
                values.filter((f) =>
                  label === "全部待办" ? !!queueFor(f) : queueFor(f) === label,
                ).length}
          </Button>
        ))}
      </div>
      <div className="flex gap-4">
        {view === "按章" && (
          <nav aria-label="商务审核章节" className="w-52 shrink-0 space-y-1">
            {chapters.map((chapter) => (
              <button
                key={chapter.id}
                type="button"
                aria-current={chapter.id === selected?.id ? "true" : undefined}
                onClick={() => setChapterId(chapter.id)}
                className={`w-full rounded-md border px-3 py-2 text-left ${
                  chapter.id === selected?.id
                    ? "border-line bg-accent-soft font-medium text-accent-text"
                    : "border-transparent hover:bg-subtle"
                }`}
              >
                <span className="block truncate text-sm text-fg">
                  {chapter.title}
                </span>
                <span className="text-xs text-fg-subtle">
                  已填 {chapter.filled}、待处理 {chapter.pending}
                </span>
              </button>
            ))}
            {!chapters.length && (
              <p className="text-xs text-fg-subtle">
                还没有章节，请先导入底稿。
              </p>
            )}
          </nav>
        )}
        <div
          role="region"
          aria-label="商务审核章节字段"
          className="min-w-0 flex-1 space-y-2"
        >
          <p className="text-xs text-fg-subtle">
            {view === "按章" ? (selected?.title ?? "未选择章节") : view} ·{" "}
            {fields.length} 个字段
            {view === "按章" && selected?.na ? ` · 不适用 ${selected.na}` : ""}
          </p>
          <DataTable
            columns={columns}
            rows={fields}
            rowKey={(field) => field.fieldId}
            empty={
              view === "按章"
                ? "本章没有字段。"
                : "当前分类没有待办，可按章查看全部字段。"
            }
          />
        </div>
      </div>

      <BusinessFieldValueDialog
        projectId={projectId}
        field={editing}
        peers={peers}
        linked={
          group
            ? values
                .filter(
                  (field) =>
                    field.sharedGroupKey === group &&
                    field.fieldId !== editing?.id &&
                    field.status !== "na",
                )
                .map((f) => labels.get(f.chapterId) ?? f.name)
            : []
        }
        onClose={() => setEditing(null)}
        onSaved={refresh}
      />

      <Dialog
        open={Boolean(naField)}
        onOpenChange={(open) => !open && setNaField(null)}
        title="标记不适用"
        description={naField ? `字段：${naField.name}` : undefined}
        footer={
          <>
            <Button disabled={busy} onClick={() => setNaField(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={busy || !naReason.trim()}
              onClick={() => {
                if (!naField) return;
                void act(
                  () =>
                    window.projects.setBusinessFieldNa(
                      projectId,
                      naField.fieldId,
                      naReason,
                    ),
                  () => setNaField(null),
                );
              }}
            >
              确认
            </Button>
          </>
        }
      >
        <Field label="不适用原因">
          <Input
            aria-label="不适用原因"
            value={naReason}
            onChange={(event) => setNaReason(event.target.value)}
          />
        </Field>
      </Dialog>
    </div>
  );
}
