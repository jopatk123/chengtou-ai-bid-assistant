import type { RunTemplateClassifyRequest } from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { formatDateTime } from "../../../../lib/format";
import {
  templateClassifyMaterialOptions,
  templateClassifyOptions,
  templateClassifyProblems,
} from "../../../../queries/templateClassify";
import { textModelSettingsKey } from "../../../../queries/textModel";

type TemplateClassifyPanelProps = {
  projectId: string;
  /** 演示模式下不给真入口。 */
  demo: boolean;
  onApplied: () => Promise<unknown> | void;
};

/**
 * 字段分类（M2-01-03）：模型只判断「怎么填、是否必填、要不要签章」，
 * 发送前把将发给模型的字段列给用户确认；建议通过校验后直接写回字段定义。
 */
export function TemplateClassifyPanel({
  projectId,
  demo,
  onApplied,
}: TemplateClassifyPanelProps) {
  const client = useQueryClient();
  const stateOptions = templateClassifyOptions(projectId);
  const state = useQuery({
    ...stateOptions,
    refetchInterval: (query) =>
      query.state.data?.latest?.status === "running" ? 500 : false,
  });
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const [confirming, setConfirming] = useState(false);
  const material = useQuery({
    ...templateClassifyMaterialOptions(projectId),
    enabled: confirming,
  });

  const run = useMutation({
    mutationKey: stateOptions.queryKey,
    mutationFn: (request: RunTemplateClassifyRequest) =>
      window.projects.runTemplateClassify(projectId, request),
    onSuccess(result) {
      if (result.status === "settings_changed")
        void client.invalidateQueries({ queryKey: textModelSettingsKey });
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: stateOptions.queryKey });
      await onApplied();
    },
  });

  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const data = state.data;
  const latest = data?.latest;
  const running = latest?.status === "running" || run.isPending;
  const problem =
    run.data && run.data.status !== "stored"
      ? templateClassifyProblems[run.data.status]
      : undefined;

  const tone =
    data?.suggestions === "current"
      ? "done"
      : data?.suggestions === "stale"
        ? "stale"
        : "neutral";
  const label =
    data?.suggestions === "current"
      ? "AI 已分类"
      : data?.suggestions === "stale"
        ? "建议已过期"
        : "未分类";

  return (
    <div className="flex items-center gap-2">
      {(problem || run.isError || latest?.status === "failed") && !running && (
        <span role="alert" className="text-xs text-failed-fg">
          {problem ?? "AI 识别未完成，已保留原清单。可重新分类。"}
        </span>
      )}
      <Badge tone={tone} dot>
        {label}
      </Badge>
      {running && (
        <Button
          size="sm"
          onClick={() => {
            const id = run.isPending ? run.variables?.runId : latest?.id;
            if (id) void window.projects.cancelTemplateClassify(projectId, id);
          }}
        >
          取消分类
        </Button>
      )}
      {data?.suggestions === "current" && latest?.applied !== undefined && (
        <span className="text-2xs text-fg-subtle">
          写回 {latest.applied} 个字段
        </span>
      )}
      <Button
        size="sm"
        icon={Sparkles}
        disabled={running || demo}
        unavailable={demo ? "演示模式仅供预览" : undefined}
        onClick={() => {
          run.reset();
          setConfirming(true);
        }}
      >
        {running ? "分类中…" : "AI 分类"}
      </Button>
      <Dialog
        open={confirming}
        onOpenChange={(value) => {
          if (!run.isPending) setConfirming(false);
          if (!value) setConfirming(false);
        }}
        title="AI 判定字段填法"
        description="发送字段名、原句、章节标题及可能涉及附件或签章的段落。每批最多 48 个位置，全部通过校验后统一更新。"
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
                将发送 {material.data.data.fields.length} 个字段或待判断段落、{" "}
                {material.data.data.chapters.length} 个章节标题， 约{" "}
                {(material.data.materialBytes / 1024).toFixed(1)} KB。
              </p>
              <p className="text-xs text-fg-subtle">
                模型：{config?.model.model ?? "未配置"}
              </p>
              <ul className="max-h-56 space-y-1 overflow-auto text-xs text-fg-subtle">
                {material.data.data.fields.map((field) => (
                  <li key={field.id} className="break-words">
                    {field.name}
                    {field.context ? ` · ${field.context}` : ""}
                  </li>
                ))}
              </ul>
            </>
          ) : material.data?.status === "blocked" ? (
            <p>
              当前不能分类：
              {material.data.reason === "template_required"
                ? "还没有投标模板。"
                : material.data.reason === "field_required"
                  ? "还没有字段候选。"
                  : "字段材料超出发送上限。"}
            </p>
          ) : (
            <p className="text-fg-subtle">正在准备材料…</p>
          )}
          {problem && <div role="alert">{problem}</div>}
          {data?.suggestions === "stale" && (
            <div role="alert">字段或章节已变化，建议重新分类。</div>
          )}
          {data?.reviewedAt && data.suggestions === "current" && (
            <p className="text-xs text-fg-subtle">
              上次分类：{formatDateTime(data.reviewedAt)}
              {data.model ? ` · ${data.model}` : ""}
            </p>
          )}
        </div>
      </Dialog>
    </div>
  );
}
