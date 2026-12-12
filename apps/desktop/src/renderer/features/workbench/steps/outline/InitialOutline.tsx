import { initialOutlineRequest } from "@chengtou/contracts";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Button } from "../../../../components/Button";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { cacheDraft, outlineDraftKey } from "./outline-draft-editor";

export function InitialOutline({
  projectId,
  revision,
  scopeVersion,
  confirmedAt,
}: {
  projectId: string;
  revision: string;
  scopeVersion: number;
  confirmedAt: string;
}) {
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
  });
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const proposal = useMutation({
    mutationFn: async () => {
      if (!config) throw new Error("请先配置文本模型。");
      return window.projects.suggestInitialOutline(
        projectId,
        revision,
        config.revision,
      );
    },
  });
  const save = useMutation({
    mutationFn: async () => {
      if (!proposal.data) throw new Error("请先生成建议。");
      const result = await window.projects.saveOutlineDraft(
        projectId,
        initialOutlineRequest(
          proposal.data,
          scopeVersion,
          confirmedAt,
          revision,
        ),
      );
      if (result.status !== "saved")
        throw new Error("目录已变化，请刷新后核对。");
      cacheDraft(
        outlineDraftKey(projectId, scopeVersion, revision),
        result.draft,
      );
    },
  });
  const error = proposal.error ?? save.error;
  return (
    <div className="space-y-2 rounded-lg border border-line bg-subtle p-3">
      <p className="font-semibold">AI 选章与评分映射</p>
      {config ? (
        <>
          <p className="text-sm text-fg-muted">
            仅发送候选标题、技术评分名称、分值和标准至 {config.model.model}（
            {config.model.baseUrl}）。采纳后仍可编辑，需另行确认一级目录。
          </p>
          <Button
            icon={Sparkles}
            disabled={proposal.isPending || save.isPending}
            onClick={() => {
              save.reset();
              proposal.mutate();
            }}
          >
            {proposal.isPending
              ? "正在生成建议…"
              : proposal.data
                ? "重新生成"
                : "发送并生成建议"}
          </Button>
        </>
      ) : (
        <p>请先在设置中配置文本模型，或在下方手工选章。</p>
      )}
      {error && (
        <p role="alert" className="text-failed-fg">
          {error.message}
        </p>
      )}
      {proposal.data && (
        <>
          <ol className="space-y-2">
            {proposal.data.chapters.map(
              ({ chapter, added, reason, scores }, i) => (
                <li key={chapter.id} className="rounded-md bg-surface p-2">
                  <p className="font-medium">
                    {i + 1}. {chapter.title} · {added ? "新增" : "原文"}
                  </p>
                  <p className="text-sm">{reason}</p>
                  <p className="text-sm text-fg-muted">
                    {scores.map((s) => s.name).join(" / ") ||
                      "格式章节，无评分"}
                  </p>
                </li>
              ),
            )}
          </ol>
          {proposal.data.excluded.length > 0 && (
            <p className="text-sm">
              未选入 · {proposal.data.excluded.join(" / ")}
            </p>
          )}
          <Button
            variant="primary"
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            采纳目录和评分映射
          </Button>
          <Button
            variant="ghost"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              proposal.reset();
            }}
          >
            放弃建议
          </Button>
        </>
      )}
    </div>
  );
}
