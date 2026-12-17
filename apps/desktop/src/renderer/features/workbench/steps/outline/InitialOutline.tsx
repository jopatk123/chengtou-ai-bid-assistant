import { useState } from "react";
import { budgetOutline } from "./word-budget";
import { SectionPreview } from "./SectionPreview";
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
    mutationKey: ["generateOutline", projectId],
    mutationFn: async () => {
      if (!config) throw new Error("请先配置文本模型。");
      return window.projects.suggestInitialOutline(
        projectId,
        revision,
        config.revision,
      );
    },
  });
  const [requested, setRequested] = useState<number>();
  const plan = proposal.data && budgetOutline(proposal.data, requested);
  const save = useMutation({
    mutationFn: async () => {
      if (!plan?.valid) throw new Error("请先生成建议。");
      const result = await window.projects.saveOutlineDraft(
        projectId,
        initialOutlineRequest(
          plan.proposal,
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
      <p className="font-semibold">AI 编制目录</p>
      {config ? (
        <>
          <p className="text-sm text-fg-muted">
            仅发送候选标题、技术评分名称、分值和标准至 {config.model.model}（
            {config.model.baseUrl}
            ）。生成各级标题、评分关联和写作要点。采纳后可调整，确认一级目录时保存新小节。
          </p>
          <Button
            variant={plan ? "secondary" : "primary"}
            icon={Sparkles}
            disabled={proposal.isPending || save.isPending}
            onClick={() => {
              save.reset();
              setRequested(undefined);
              proposal.mutate();
            }}
          >
            {proposal.isPending
              ? "正在生成建议…"
              : proposal.data
                ? "重新生成"
                : "发送并生成完整目录"}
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
      {plan && (
        <>
          {plan.leaves > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label>
                AI 写作总字数{" "}
                <input
                  className="w-28 rounded-md border border-line-strong bg-surface px-2 py-1"
                  type="number"
                  min={plan.min}
                  max={plan.max}
                  value={plan.total || ""}
                  disabled={save.isPending}
                  onChange={(e) => setRequested(Number(e.target.value))}
                />
              </label>
              <span className="text-fg-muted">
                {plan.leaves} 个写作小节 · 按分值和小节数分配
              </span>
              {!plan.valid && (
                <span role="alert" className="text-failed-fg">
                  请输入 {plan.min} 至 {plan.max} 的整数字数
                </span>
              )}
            </div>
          )}
          <ol className="space-y-2">
            {plan.proposal.chapters.map(
              ({ chapter, added, reason, scores }, i) => (
                <li key={chapter.id} className="rounded-md bg-surface p-2">
                  <p className="font-medium">
                    {i + 1}. {chapter.title} · {added ? "新增" : "原文"}{" "}
                    {plan.valid &&
                      chapter.targetWords &&
                      " · " + chapter.targetWords + " 字"}
                  </p>
                  <p className="text-sm">{reason}</p>
                  <p className="text-sm text-fg-muted">
                    {scores
                      .map((s) => s.name + " " + s.points + " 分")
                      .join(" / ") || "格式章节，无评分"}
                  </p>
                  {chapter.note && (
                    <p className="mt-1 text-sm">{chapter.note}</p>
                  )}
                  {chapter.sections && (
                    <SectionPreview
                      nodes={chapter.sections}
                      scores={scores}
                      number={String(i + 1)}
                    />
                  )}
                </li>
              ),
            )}
          </ol>
          {plan.proposal.excluded.length > 0 && (
            <p className="text-sm">
              未选入 · {plan.proposal.excluded.join(" / ")}
            </p>
          )}
          <Button
            variant="primary"
            disabled={save.isPending || !plan.valid}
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
