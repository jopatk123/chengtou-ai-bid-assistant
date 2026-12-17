import type {
  BusinessFilledDraftResult,
  RunBusinessFillRequest,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Database, FileDown, Sparkles } from "lucide-react";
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
import {
  BusinessFieldValueDialog,
  type BusinessEditableField,
} from "./BusinessFieldValueDialog";

type Props = {
  reviewOnly?: boolean;
  projectId: string;
  demo: boolean;
  onChanged: () => Promise<unknown> | void;
};

const SOURCE_LABEL: Record<string, string> = {
  user: "人工",
  credential: "资信库",
  tender: "招标文件",
  fact: "项目事实",
  ai: "AI 候选",
  rule: "规则",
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
  const [confirming, setConfirming] = useState(false);
  const [manual, setManual] = useState(false);
  const [editing, setEditing] = useState<BusinessEditableField | null>(null);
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
    mutationFn: () => window.projects.resolveBusinessAuthorities(projectId),
    onSuccess: refresh,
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
          已填 {data?.stats.filled ?? 0} / {data?.stats.total ?? 0} · 待处理{" "}
          {data?.manual.length ?? 0} · 不适用 {data?.stats.na ?? 0} · 权威直取{" "}
          {data?.authorityResolved ?? 0}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button
            size="sm"
            icon={ClipboardList}
            onClick={() => setManual(true)}
          >
            人工事项 {data?.manual.length ?? 0}
          </Button>
          {!reviewOnly && (
            <Button
              size="sm"
              icon={Database}
              disabled={running || demo || authority.isPending}
              unavailable={demo ? "演示模式仅供预览" : undefined}
              onClick={() => authority.mutate()}
            >
              按权威数据取值
            </Button>
          )}
          <Button
            size="sm"
            icon={FileDown}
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
              disabled={running || demo}
              unavailable={demo ? "演示模式仅供预览" : undefined}
              onClick={() => {
                run.reset();
                setConfirming(true);
              }}
            >
              {running ? "回填中…" : "AI 回填剩余字段"}
            </Button>
          )}
        </div>
      </div>
      {(problem || authority.isError) && (
        <div role="alert" className="text-sm text-failed-fg">
          {problem ?? "按权威数据取值失败，请重试。"}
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
            <span className="text-fg">回填底稿已生成：{draft.path}</span>
            <span className="text-fg-subtle">
              已写 {draft.filled} · 不适用 {draft.na} · 留白{" "}
              {draft.skipped.length}
            </span>
            <Button
              size="sm"
              className="ml-auto"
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
        description="先按权威数据取值，再由模型给出其余字段的候选值；报价、身份、签署日期与签章位不替你确认。"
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

      <Dialog
        open={manual}
        onOpenChange={(open) => !open && setManual(false)}
        title="人工事项清单"
        description="签章、人工字段、无法确定与缺附件集中在这里，逐条兜底。"
        wide
        footer={<Button onClick={() => setManual(false)}>关闭</Button>}
      >
        {data?.manual.length ? (
          <div className="space-y-2">
            {data.manual.map((item) => (
              <div
                key={item.fieldId}
                className="flex items-center gap-3 rounded-md border border-line bg-subtle px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{item.name}</p>
                  <p className="text-xs text-fg-subtle">{item.reason}</p>
                </div>
                <Button
                  size="sm"
                  disabled={demo}
                  onClick={() =>
                    setEditing({ id: item.fieldId, name: item.name })
                  }
                >
                  人工填
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-fg-subtle">没有待人工处理的事项。</p>
        )}
      </Dialog>

      <BusinessFieldValueDialog
        projectId={projectId}
        field={editing}
        onClose={() => setEditing(null)}
        onSaved={refresh}
      />

      {data?.values.some((item) => item.value) ? (
        <div className="space-y-1 border-t border-line pt-3">
          {data.values
            .filter((item) => item.value)
            .slice(0, 8)
            .map((item) => (
              <div key={item.fieldId} className="flex gap-3 text-xs">
                <span className="w-40 shrink-0 truncate text-fg-muted">
                  {item.name}
                </span>
                <span className="min-w-0 flex-1 truncate text-fg selectable">
                  {item.value}
                </span>
                <span className="shrink-0 text-fg-subtle">
                  {item.source
                    ? (SOURCE_LABEL[item.source] ?? item.source)
                    : ""}
                </span>
              </div>
            ))}
        </div>
      ) : null}
    </div>
  );
}
