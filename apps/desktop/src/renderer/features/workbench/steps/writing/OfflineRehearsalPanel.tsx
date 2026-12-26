import {
  periodNoun,
  type OfflineRehearsalBlocker,
  type OfflineRehearsalRequest,
  type OfflineRehearsalResult,
  type TenderKind,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FlaskConical } from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { useWorkbench } from "../../../../queries/projects";
import { offlineRehearsalKey } from "../../../../queries/offlineRehearsal";
import { SourceRef } from "../../SourceRef";

const blockers: Record<OfflineRehearsalBlocker, string> = {
  outline_required: "确认一级目录后可演练。",
  outline_stale: "目录或评分映射已变化，请先复核目录。",
  chapter_excluded: "此章不在当前确认的目录中。",
  fact_required: "确认本章采用的服务期限后可演练。",
  fact_stale: "请先重新确认服务期限。",
  evidence_unavailable: "本章依据不可用，请核对评分和原文。",
  non_ai_chapter: "本章未选择 AI 写作，请在一级目录中核对内容模式。",
  plan_required: "先保存本章写作计划，再进行离线演练。",
  plan_stale: "先按新依据复核并保存写作计划。",
  source_excerpt_unavailable: "无法定位本章原文，请核对评分与期限的出处。",
  requirements_incomplete:
    "技术要求的章节范围或评审项编号不完整，请核对原文与评分依据。",
  source_excerpt_limit: "本章原文摘录超出上限，未运行演练。",
};

function rehearsalBlocker(reason: OfflineRehearsalBlocker, kind: TenderKind) {
  if (reason === "fact_required")
    return `确认本章采用的${periodNoun(kind)}后可演练。`;
  if (reason === "fact_stale") return `请先重新确认${periodNoun(kind)}。`;
  return blockers[reason];
}

function resultMessage(
  result: OfflineRehearsalResult | undefined,
  kind: TenderKind,
) {
  switch (result?.status) {
    case "blocked":
      return rehearsalBlocker(result.reason, kind);
    case "input_changed":
      return "写作依据或计划已变化。请核对后重试，未保存新候选。";
    case "candidate_changed":
      return "已有更新的离线候选。请核对当前版本，未覆盖已有候选。";
    case "invalid_output":
    case "provider_failed":
      return "未生成可用候选，之前的候选未改动。";
    default:
      return null;
  }
}

export function OfflineRehearsalPanel({
  projectId,
  chapterId,
  outlineConfirmationId,
  refreshingOutline,
}: {
  projectId: string;
  chapterId: string;
  outlineConfirmationId?: string;
  refreshingOutline: boolean;
}) {
  const client = useQueryClient();
  const tenderKind = useWorkbench(projectId).data?.tenderKind ?? "service";
  const queryKey = [
    ...offlineRehearsalKey(projectId, chapterId),
    outlineConfirmationId,
  ] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => window.projects.readOfflineRehearsal(projectId, chapterId),
    refetchOnMount: "always",
  });
  const mutation = useMutation({
    mutationFn: (request: OfflineRehearsalRequest) =>
      window.projects.runOfflineRehearsal(projectId, chapterId, request),
    onSettled: async (result) => {
      await client.invalidateQueries({
        queryKey: offlineRehearsalKey(projectId, chapterId),
      });
      if (result?.status === "saved")
        await client.invalidateQueries({ queryKey: ["projects"] });
    },
  });
  const waiting = refreshingOutline || query.isFetching || query.isPending;
  const { candidate, input, needsReview } = query.data ?? {};
  const ready = input?.status === "ready" && !query.isError;
  const error = mutation.isError
    ? "演练未完成，之前的候选未改动。"
    : resultMessage(mutation.data, tenderKind);

  return (
    <Section
      title="单节离线演练"
      description="用本地模板检查本章的计划与出处。不调用模型，不采用到正文，也不进入 Word 导出。"
      actions={
        <Button
          icon={FlaskConical}
          disabled={!ready || waiting || mutation.isPending}
          onClick={() => {
            if (
              input?.status === "ready" &&
              !waiting &&
              !mutation.isPending &&
              !query.isError
            )
              mutation.mutate({
                inputKey: input.inputKey,
                expectedCandidateId: candidate?.id ?? null,
              });
          }}
        >
          {mutation.isPending
            ? "正在演练…"
            : candidate
              ? "重新演练"
              : "运行离线演练"}
        </Button>
      }
    >
      <div className="space-y-3">
        {error && (
          <p
            role="alert"
            className="rounded-md bg-stale-soft p-3 text-sm text-stale-fg"
          >
            {error}
          </p>
        )}
        {waiting ? (
          <p role="status" className="text-sm text-fg-muted">
            正在核对演练依据…
          </p>
        ) : query.isError ? (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="text-sm text-stale-fg">
              暂时无法读取离线候选。
            </p>
            <Button size="sm" onClick={() => void query.refetch()}>
              重试读取演练
            </Button>
          </div>
        ) : (
          <>
            {input && input.status !== "ready" && (
              <p role="status" className="text-sm text-fg-muted">
                {rehearsalBlocker(input.status, tenderKind)}
              </p>
            )}
            {candidate ? (
              <div className="space-y-3 rounded-lg border border-line bg-subtle p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={needsReview ? "stale" : "neutral"}>
                    {needsReview ? "旧演练待复核" : "离线候选已保存"}
                  </Badge>
                  <span className="text-xs text-fg-muted">
                    {formatDateTime(candidate.savedAt)} 保存
                  </span>
                </div>
                <div
                  aria-label="离线候选预览"
                  className="selectable space-y-2 whitespace-pre-wrap break-words text-sm text-fg"
                >
                  {candidate.paragraphs.map((text, index) => (
                    <p key={index}>{text}</p>
                  ))}
                </div>
                {needsReview ? (
                  <p className="text-xs text-stale-fg">
                    保留旧结果供核对。依据更新后请重新演练。
                  </p>
                ) : (
                  <ul
                    aria-label="离线演练引用出处"
                    className="flex flex-wrap gap-2 border-t border-line pt-2 text-xs text-fg-muted"
                  >
                    {candidate.sources.map(({ kind, id, source }) => (
                      <li
                        key={id}
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        <span>
                          {kind === "technical_requirement"
                            ? "技术要求原文"
                            : kind === "service_period"
                              ? periodNoun(tenderKind)
                              : "技术评分"}
                        </span>
                        <SourceRef target={source} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : ready ? (
              <p className="text-sm text-fg-muted">本章还没有离线候选。</p>
            ) : null}
          </>
        )}
      </div>
    </Section>
  );
}
