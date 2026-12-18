import type {
  BusinessFilledDraftResult,
  RunBusinessFillRequest,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, FileDown, Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import {
  businessFillMaterialOptions,
  businessFillOptions,
  businessFillProblems,
} from "../../../../queries/businessFill";
import { textModelSettingsKey } from "../../../../queries/textModel";
type Props = {
  reviewOnly?: boolean;
  projectId: string;
  demo: boolean;
  onChanged: () => Promise<unknown> | void;
};

/** 商务回填（M2-02）：AI 出候选，权威数据优先，人工只做核对与兜底。 */
export function BusinessFillPanel({
  projectId,
  demo,
  onChanged,
  reviewOnly,
}: Props) {
  const client = useQueryClient();
  const options = businessFillOptions(projectId);
  const state = useQuery({
    ...options,
    refetchInterval: (query) =>
      query.state.data?.latest?.status === "running" ? 500 : false,
  });
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const [resultNote, setResultNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [generated, setGenerated] = useState<{
    result: BusinessFilledDraftResult;
    snapshot: string;
  } | null>(null);
  const snapshot = JSON.stringify(state.data?.values ?? []);
  const draft =
    generated && generated.snapshot === snapshot ? generated.result : null;
  const [draftError, setDraftError] = useState("");
  const material = useQuery({
    ...businessFillMaterialOptions(projectId),
    enabled: confirming,
  });

  const refresh = async () => {
    await client.invalidateQueries({ queryKey: options.queryKey });
    await onChanged();
  };

  const authority = useMutation({
    mutationFn: async (withAi: boolean) => {
      setResultNote("");
      run.reset();
      await window.projects.resolveBusinessAuthorities(projectId);
      return withAi;
    },
    onSuccess: async (withAi: boolean) => {
      await refresh();
      if (!withAi || !config) {
        setResultNote(
          withAi
            ? "本地取值已完成。配置文本模型后可继续回填。"
            : "本地取值已完成。",
        );
        return;
      }
      const next = await client.fetchQuery(
        businessFillMaterialOptions(projectId),
      );
      if (next.status === "blocked" && next.reason === "field_required") {
        setResultNote("本地取值已完成，无需发送给模型。");
        return;
      }
      setConfirming(true);
    },
  });
  const run = useMutation({
    mutationFn: (request: RunBusinessFillRequest) =>
      window.projects.runBusinessFill(projectId, request),
    onSuccess(result) {
      if (result.status === "settings_changed")
        void client.invalidateQueries({ queryKey: textModelSettingsKey });
    },
    onSettled: refresh,
  });
  const draftBuild = useMutation({
    mutationFn: async () => ({
      snapshot,
      result: await window.projects.buildBusinessFilledDraft(projectId),
    }),
    onMutate() {
      setGenerated(null);
    },
    onSuccess(result) {
      setGenerated(result);
      setDraftError("");
    },
    onError(cause) {
      setDraftError(
        cause instanceof Error ? cause.message : "生成回填底稿失败，请重试。",
      );
    },
  });

  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const data = state.data;
  const running = data?.latest?.status === "running" || run.isPending;
  const problem =
    run.data && run.data.status !== "stored"
      ? businessFillProblems[run.data.status]
      : undefined;

  return (
    <div
      role="region"
      aria-label="商务回填状态"
      className="space-y-3 rounded-md border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-fg">商务回填</span>
        <Badge tone={data?.suggestions === "current" ? "done" : "neutral"} dot>
          {data?.suggestions === "current" ? "AI 已回填" : "待回填"}
        </Badge>
        <span className="text-xs text-fg-subtle">
          已填 {data?.stats.filled ?? 0} / {data?.stats.total ?? 0} · 人工事项{" "}
          {data?.manual.length ?? 0} · 不适用 {data?.stats.na ?? 0} · 权威直取{" "}
          {data?.authorityResolved ?? 0}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {!reviewOnly && (
            <Button
              size="sm"
              icon={Database}
              disabled={running || demo || authority.isPending}
              unavailable={demo ? "演示模式仅供预览" : undefined}
              onClick={() => authority.mutate(false)}
            >
              仅本地取值
            </Button>
          )}
          <Button
            size="sm"
            icon={FileDown}
            variant={reviewOnly && !draft ? "primary" : "secondary"}
            disabled={
              demo ||
              draftBuild.isPending ||
              running ||
              authority.isPending ||
              !data
            }
            unavailable={demo ? "演示模式仅供预览" : undefined}
            onClick={() => draftBuild.mutate()}
          >
            {draftBuild.isPending ? "生成中…" : "生成回填底稿"}
          </Button>
          {!reviewOnly && (
            <Button
              size="sm"
              variant="primary"
              icon={Sparkles}
              disabled={running || demo || authority.isPending}
              unavailable={demo ? "演示模式仅供预览" : undefined}
              onClick={() => {
                authority.mutate(true);
              }}
            >
              {running || authority.isPending ? "回填中…" : "一键回填"}
            </Button>
          )}
        </div>
      </div>
      {resultNote && (
        <p role="status" className="text-xs text-fg-muted">
          {resultNote}
        </p>
      )}
      {(problem || authority.isError || run.isError || state.isError) && (
        <div role="alert" className="text-sm text-failed-fg">
          {problem ?? "读取或回填失败，请核对字段后重试。"}
        </div>
      )}
      {draftError && (
        <div role="alert" className="text-sm text-failed-fg">
          {draftError}
        </div>
      )}
      {generated && !draft && (
        <p className="text-xs text-fg-subtle">
          字段已变化，请重新生成回填底稿。
        </p>
      )}
      {draft && (
        <div className="space-y-1 rounded-md border border-line bg-subtle px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-fg" title={draft.path}>
              回填底稿已生成：{draft.path.split(/[\\/]/u).at(-1)}
            </span>
            <span className="text-fg-subtle">
              已写 {draft.filled} · 不适用 {draft.na} · 留白{" "}
              {draft.skipped.length}
            </span>
            <Button
              size="sm"
              className="ml-auto"
              variant={reviewOnly ? "primary" : "secondary"}
              onClick={async () => {
                const opened = await window.projects
                  .openBusinessFilledDraft(projectId)
                  .catch(() => false);
                setDraftError(
                  opened ? "" : "无法打开回填底稿，请核对文件或重新生成。",
                );
              }}
            >
              打开回填底稿
            </Button>
          </div>
          {draft.skipped.length > 0 && (
            <ul className="max-h-48 overflow-y-auto text-fg-subtle">
              {draft.skipped.map((item) => (
                <li key={item.fieldId}>
                  {item.name}：{item.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Dialog
        open={confirming}
        onOpenChange={(open) => !open && setConfirming(false)}
        title="AI 回填剩余字段"
        description="已完成本地取值，取消发送会保留本地结果。模型给出其余字段的候选值。报价、身份、签署日期与签章位不替你确认。"
        footer={
          <>
            <Button
              disabled={run.isPending}
              onClick={() => setConfirming(false)}
            >
              取消
            </Button>
            <Button
              variant="primary"
              disabled={
                run.isPending ||
                !config ||
                material.data?.status !== "ready" ||
                material.isFetching
              }
              onClick={() => {
                if (
                  !config ||
                  material.data?.status !== "ready" ||
                  material.isFetching
                )
                  return;
                run.mutate({
                  runId: crypto.randomUUID(),
                  reviewKey: material.data.reviewKey,
                  settingsRevision: config.revision,
                });
                setConfirming(false);
              }}
            >
              发送给模型
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          {material.data?.status === "ready" ? (
            <>
              <p>
                将发送 {material.data.data.fields.length} 个字段、{" "}
                {material.data.data.authorities.length} 条权威数据，约{" "}
                {(material.data.materialBytes / 1024).toFixed(1)} KB。
              </p>
              <p className="text-xs text-fg-subtle">
                模型：{config?.model.model ?? "未配置"}
              </p>
              <ul className="space-y-1 text-xs text-fg-subtle">
                {material.data.data.fields.slice(0, 6).map((field) => (
                  <li key={field.id} className="truncate">
                    {field.name}
                    {field.context ? ` · ${field.context}` : ""}
                  </li>
                ))}
                {material.data.data.fields.length > 6 && (
                  <li>…共 {material.data.data.fields.length} 个</li>
                )}
              </ul>
            </>
          ) : material.data?.status === "blocked" ? (
            <p>
              当前不能回填：
              {material.data.reason === "template_required"
                ? "还没有投标模板。"
                : material.data.reason === "template_unconfirmed"
                  ? "请先确认字段清单。"
                  : material.data.reason === "field_required"
                    ? "没有需要 AI 出候选的字段。"
                    : "材料超出发送上限。"}
            </p>
          ) : (
            <p className="text-fg-subtle">正在准备材料…</p>
          )}
          {problem && <div role="alert">{problem}</div>}
        </div>
      </Dialog>
    </div>
  );
}
