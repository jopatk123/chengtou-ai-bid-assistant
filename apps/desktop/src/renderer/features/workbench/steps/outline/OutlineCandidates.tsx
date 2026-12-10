import type { OutlineCandidate, OutlineDraft } from "@chengtou/contracts";
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { refreshOutlineSelection } from "../../../../queries/outlineSelection";
import { Section } from "../../../../components/Panel";
import { SourceRef } from "../../SourceRef";

export function OutlineCandidates({
  projectId,
  scopeVersion,
  confirmedAt,
  analysisRevision,
}: {
  projectId: string;
  scopeVersion?: number;
  confirmedAt?: string;
  analysisRevision?: string;
}) {
  const draftKey = [
    "outlineDraft",
    projectId,
    scopeVersion,
    analysisRevision,
  ] as const;
  const draft = useQuery({
    queryKey: draftKey,
    queryFn: () => window.projects.readOutlineDraft(projectId),
    refetchOnMount: "always",
  });
  const candidates = useQuery({
    queryKey: ["outlineCandidates", projectId, scopeVersion, analysisRevision],
    queryFn:
      scopeVersion && confirmedAt && analysisRevision
        ? () =>
            window.projects.outlineCandidates(
              projectId,
              scopeVersion,
              confirmedAt,
            )
        : skipToken,
  });

  return (
    <Section
      title="一级目录候选"
      description={
        scopeVersion && confirmedAt && analysisRevision
          ? `投标范围 V${scopeVersion} · 按原文顺序`
          : "确认招标解析后可在这里选章。"
      }
    >
      {draft.isError ? (
        <p role="alert">
          无法读取已保存的草稿。{" "}
          <Button onClick={() => draft.refetch()}>重试读取草稿</Button>
        </p>
      ) : draft.isPending ? (
        <p>正在读取草稿…</p>
      ) : (
        <>
          {draft.data?.needsReview && (
            <div
              role="status"
              className="mb-4 rounded-md bg-stale-soft p-3 text-stale-fg"
            >
              <p className="font-semibold">旧草稿待复核</p>
              <p>投标范围或解析结果已变化，旧选章未套用到当前范围。</p>
              {draft.data.chapters.length > 0 && (
                <ul aria-label="旧草稿选章" className="list-disc pl-5">
                  {draft.data.chapters.map((chapter) => (
                    <li key={chapter.id}>{chapter.title}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {scopeVersion && confirmedAt && analysisRevision ? (
            candidates.isError ? (
              <p role="alert">
                读取候选失败，请核对解析确认状态。{" "}
                <Button onClick={() => candidates.refetch()}>
                  重试读取候选
                </Button>
              </p>
            ) : candidates.isPending ? (
              <p>正在读取投标文件格式…</p>
            ) : candidates.data.length > 0 ? (
              <OutlineChoices
                key={JSON.stringify([
                  projectId,
                  scopeVersion,
                  analysisRevision,
                  draft.data?.savedAt,
                ])}
                projectId={projectId}
                scopeVersion={scopeVersion}
                confirmedAt={confirmedAt}
                analysisRevision={analysisRevision}
                candidates={candidates.data}
                draft={draft.data}
              />
            ) : (
              <p>未从当前范围的投标文件格式中识别出一级章节，请核对原文。</p>
            )
          ) : null}
        </>
      )}
    </Section>
  );
}

function OutlineChoices({
  projectId,
  scopeVersion,
  confirmedAt,
  analysisRevision,
  candidates,
  draft,
}: {
  projectId: string;
  scopeVersion: number;
  confirmedAt: string;
  analysisRevision: string;
  candidates: OutlineCandidate[];
  draft: OutlineDraft | null;
}) {
  const currentDraft = draft?.needsReview ? null : draft;
  const savedIds = currentDraft?.chapters.map((chapter) => chapter.id) ?? [];
  const [selected, setSelected] = useState(() => new Set(savedIds));
  const changed =
    selected.size !== savedIds.length ||
    savedIds.some((id) => !selected.has(id));
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      window.projects.saveOutlineDraft(projectId, {
        scopeVersion,
        analysisConfirmedAt: confirmedAt,
        analysisRevision,
        candidateIds: [...selected],
      }),
    onSuccess: () =>
      Promise.all([
        refreshOutlineSelection(client, projectId),
        client.invalidateQueries({ queryKey: ["outlineDraft", projectId] }),
        client.invalidateQueries({
          queryKey: ["outlineScoreMappings", projectId],
        }),
      ]),
  });
  return (
    <div className="space-y-3">
      <ol aria-label="一级目录候选" className="list-decimal space-y-2 pl-5">
        {candidates.map((candidate) => (
          <li key={candidate.id}>
            <label className="mr-2 inline-flex items-center gap-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={selected.has(candidate.id)}
                disabled={save.isPending}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setSelected((previous) => {
                    const next = new Set(previous);
                    if (checked) next.add(candidate.id);
                    else next.delete(candidate.id);
                    return next;
                  });
                }}
              />
              {candidate.title}
            </label>
            <SourceRef target={candidate.source} />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={!changed || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending
            ? "正在保存…"
            : draft?.needsReview
              ? "保存并替换旧草稿"
              : "保存一级目录草稿"}
        </Button>
        <span role="status">
          {changed
            ? `已选 ${selected.size} 章，尚未保存`
            : currentDraft
              ? `草稿已保存 · ${savedIds.length} 章`
              : "保存草稿不会确认一级目录。"}
        </span>
      </div>
      {save.isError && (
        <p role="alert">草稿未保存，请核对当前解析确认状态后重试。</p>
      )}
    </div>
  );
}
