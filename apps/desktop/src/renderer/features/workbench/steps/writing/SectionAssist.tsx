import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "../../../../components/Button";
import { Input } from "../../../../components/Input";
import { textModelSettingsKey } from "../../../../queries/textModel";
import type { SectionAssistRequest } from "@chengtou/contracts";

export function SectionAssist({
  projectId,
  chapterId,
  bodyId,
  original,
  selection,
  disabled,
  apply,
}: {
  projectId: string;
  chapterId: string;
  bodyId: string;
  original: string;
  selection: [number, number];
  disabled: boolean;
  apply: (value: string) => void;
}) {
  const [instruction, setInstruction] = useState("润色");
  const [start, end] = selection;
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const { data: material, isFetching } = useQuery({
    queryKey: ["sectionDraft", projectId, chapterId, "assist", bodyId],
    queryFn: () =>
      window.projects.readSectionModelMaterial(projectId, chapterId),
    refetchOnMount: "always",
  });
  const run = useMutation({
    mutationFn: (request: SectionAssistRequest) =>
      window.projects.assistSection(projectId, chapterId, request),
  });
  if (
    settings.data?.status !== "ready" ||
    material?.status !== "ready" ||
    material.data.responseColumns
  )
    return null;
  const config = settings.data;
  const base = {
    bodyId,
    reviewKey: material.reviewKey,
    settingsRevision: config.revision,
  };
  const busy = disabled || run.isPending || isFetching || settings.isFetching;
  const criteria = material.data.criteria;
  const result = run.data;
  const snapshot = run.variables;
  const stale = disabled || snapshot?.reviewKey !== base.reviewKey;
  const addition =
    result?.mode === "review"
      ? result.items
          .map((item) => item.supplement)
          .filter(Boolean)
          .join("\n\n")
      : "";
  return (
    <div className="mt-3 space-y-2 rounded-md bg-subtle p-3 text-sm">
      <p className="break-all text-xs text-fg-muted">
        发送至 {config.model.model} · {config.model.baseUrl}。审稿发送本节正文和{" "}
        {criteria.length} 条评分要求，改写仅发送选段和指令。
        {disabled
          ? "请先保存修改并重新打开编辑器。"
          : "建议需采纳并保存才生效。"}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {!!criteria.length && (
          <Button
            size="sm"
            disabled={busy}
            onClick={() => run.mutate({ ...base, mode: "review" })}
          >
            发送并检查评分响应
          </Button>
        )}
        {[
          "润色",
          "扩写",
          "精简",
          ...(material.data.plan.wantsTable ? ["转为表格"] : []),
        ].map((name) => (
          <Button
            size="sm"
            key={name}
            disabled={busy}
            onClick={() => setInstruction(name)}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="flex gap-2">
        <Input
          aria-label="选段修改要求"
          value={instruction}
          maxLength={500}
          disabled={busy}
          onChange={(event) => setInstruction(event.target.value)}
        />
        <Button
          size="sm"
          disabled={busy || end <= start || !instruction.trim()}
          onClick={() =>
            run.mutate({ ...base, mode: "rewrite", start, end, instruction })
          }
        >
          {end > start
            ? "发送并改写选段（" + (end - start) + " 字符）"
            : "先在正文选中文字"}
        </Button>
      </div>
      {run.isPending && <p role="status">正在审校…</p>}
      {run.isError && (
        <p role="alert" className="text-stale-fg">
          {run.error.message}
        </p>
      )}
      {result && stale && <p>正文或材料已变化，本次建议已收起。</p>}
      {!stale && result?.mode === "review" && (
        <div className="space-y-2">
          {result.items.map((item) => (
            <div
              key={item.index}
              className="rounded-md border border-line bg-surface p-2"
            >
              <strong>
                {criteria[item.index]?.name} ·{" "}
                {
                  { covered: "已响应", partial: "部分响应", missing: "未响应" }[
                    item.status
                  ]
                }
              </strong>
              {item.quote && (
                <blockquote className="text-xs text-fg-muted">
                  「{item.quote}」
                </blockquote>
              )}
              {item.gap && <p className="text-stale-fg">{item.gap}</p>}
              {item.supplement && (
                <p className="selectable whitespace-pre-wrap">
                  {item.supplement}
                </p>
              )}
            </div>
          ))}
          {addition && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => apply(original + "\n\n" + addition)}
            >
              将补写建议追加到编辑区
            </Button>
          )}
        </div>
      )}
      {!stale && result?.mode === "rewrite" && snapshot?.mode === "rewrite" && (
        <>
          <p className="whitespace-pre-wrap text-fg-muted">
            原文 · {original.slice(snapshot.start, snapshot.end)}
          </p>
          <p className="selectable whitespace-pre-wrap">{result.replacement}</p>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              apply(
                original.slice(0, snapshot.start) +
                  result.replacement +
                  original.slice(snapshot.end),
              )
            }
          >
            替换原选段
          </Button>
        </>
      )}
    </div>
  );
}
