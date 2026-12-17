import type { SuboutlineEditNode, SuboutlineState } from "@chengtou/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Button } from "../../../../components/Button";
import { textModelSettingsKey } from "../../../../queries/textModel";
import type { ScoreItem } from "../../../../queries/viewModels";
import { SectionPreview } from "./SectionPreview";

export function ChapterSuggestion({
  projectId,
  rootId,
  state,
  scores,
  number,
  onApply,
}: {
  projectId: string;
  rootId: string;
  state: SuboutlineState;
  scores: ScoreItem[];
  number: string;
  onApply: (nodes: SuboutlineEditNode[]) => void;
}) {
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
  });
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const suggestion = useMutation({
    mutationFn: () => {
      if (!config || !state.outlineConfirmationId)
        throw new Error("请先确认目录并配置模型。");
      return window.projects.suggestChapter(
        projectId,
        rootId,
        state.outlineConfirmationId,
        state.saved?.id ?? null,
        config.revision,
      );
    },
  });
  if (!config) return null;
  return (
    <div className="space-y-2 rounded-lg border border-line bg-subtle p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          icon={Sparkles}
          disabled={suggestion.isPending}
          onClick={() => suggestion.mutate()}
        >
          {suggestion.isPending ? "正在细化…" : "AI 细化本章"}
        </Button>
        <span className="text-xs text-fg-muted">
          发送本章标题和关联评分标准、名称、分值至 {config.model.model}（
          {config.model.baseUrl}）
        </span>
      </div>
      {suggestion.error && <p role="alert">{suggestion.error.message}</p>}
      {suggestion.data && (
        <>
          <SectionPreview
            nodes={suggestion.data}
            number={number}
            scores={scores}
          />
          <p>
            采纳将替换本章编辑区的内容。可放弃修改恢复已保存版本，确认后生效。
          </p>
          <Button
            onClick={() => {
              if (suggestion.data) onApply(suggestion.data);
              suggestion.reset();
            }}
          >
            采纳到编辑区
          </Button>
          <Button variant="ghost" onClick={() => suggestion.reset()}>
            保留原目录
          </Button>
        </>
      )}
    </div>
  );
}
