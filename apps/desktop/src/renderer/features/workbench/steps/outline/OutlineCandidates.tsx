import type { OutlineCandidate, OutlineDraft } from "@chengtou/contracts";
import { skipToken, useQuery } from "@tanstack/react-query";
import { Button } from "../../../../components/Button";
import { Section } from "../../../../components/Panel";
import { SourceRef } from "../../SourceRef";
import {
  changeOutlineSelection,
  discardOutlineEdit,
  outlineDraftKey,
  saveOutlineEdit,
  useOutlineDraftEdit,
} from "./outline-draft-editor";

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
  const draft = useQuery({
    queryKey: outlineDraftKey(projectId, scopeVersion, analysisRevision),
    queryFn: () => window.projects.readOutlineDraft(projectId),
    refetchOnMount: "always",
  });
  const savedDraft = draft.data;
  const oldDraft =
    savedDraft &&
    (savedDraft.needsReview ||
      savedDraft.scopeVersion !== scopeVersion ||
      savedDraft.analysisRevision !== analysisRevision)
      ? savedDraft
      : null;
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
          {oldDraft && (
            <div
              role="status"
              className="mb-4 rounded-md bg-stale-soft p-3 text-stale-fg"
            >
              <p className="font-semibold">旧草稿待复核</p>
              <p>投标范围或解析结果已变化，旧选章未套用到当前范围。</p>
              {oldDraft.chapters.length > 0 && (
                <ul aria-label="旧草稿选章" className="list-disc pl-5">
                  {oldDraft.chapters.map((chapter) => (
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
                projectId={projectId}
                scopeVersion={scopeVersion}
                confirmedAt={confirmedAt}
                analysisRevision={analysisRevision}
                candidates={candidates.data}
                draft={draft.data}
                needsReview={!!oldDraft}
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
  needsReview,
}: {
  projectId: string;
  scopeVersion: number;
  confirmedAt: string;
  analysisRevision: string;
  candidates: OutlineCandidate[];
  draft: OutlineDraft | null;
  needsReview: boolean;
}) {
  const key = outlineDraftKey(projectId, scopeVersion, analysisRevision);
  const edit = useOutlineDraftEdit(key);
  const savedIds = needsReview
    ? []
    : (draft?.chapters.map((chapter) => chapter.id) ?? []);
  const selected = new Set(edit?.request.candidateIds ?? savedIds);

  function select(id: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    changeOutlineSelection(
      key,
      {
        scopeVersion,
        analysisConfirmedAt: confirmedAt,
        analysisRevision,
        expectedVersion: edit?.request.expectedVersion ?? draft?.version ?? 0,
        candidateIds: [...next],
      },
      next.size !== savedIds.length ||
        savedIds.some((savedId) => !next.has(savedId)),
      needsReview,
    );
  }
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
                disabled={edit?.status === "saving"}
                onChange={(event) =>
                  select(candidate.id, event.currentTarget.checked)
                }
              />
              {candidate.title}
            </label>
            <SourceRef target={candidate.source} />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        {needsReview &&
          edit?.status !== "conflict" &&
          edit?.status !== "failed" && (
            <Button
              disabled={edit?.status !== "review"}
              onClick={() => saveOutlineEdit(key)}
            >
              保存并替换旧草稿
            </Button>
          )}
        <span role="status">
          {edit?.status === "scheduled" || edit?.status === "saving"
            ? "正在保存草稿…"
            : edit
              ? `已选 ${selected.size} 章，尚未保存`
              : draft && !needsReview
                ? `草稿已保存 · ${savedIds.length} 章`
                : needsReview
                  ? null
                  : "勾选后自动保存草稿。"}
        </span>
      </div>
      {edit?.status === "conflict" && (
        <div className="space-y-2">
          <p role="alert">另一窗口已保存新草稿，请核对后选择保留哪一份。</p>
          <p>已保存的选章</p>
          {edit.latest.chapters.length ? (
            <ul aria-label="另一窗口已保存的选章" className="list-disc pl-5">
              {edit.latest.chapters.map((chapter) => (
                <li key={chapter.id}>{chapter.title}</li>
              ))}
            </ul>
          ) : (
            <p>已保存的草稿未选任何章节。</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => discardOutlineEdit(key)}>
              采用已保存草稿
            </Button>
            <Button onClick={() => saveOutlineEdit(key, edit.latest.version)}>
              用本次选章替换
            </Button>
          </div>
        </div>
      )}
      {edit?.status === "failed" && (
        <div className="space-y-2">
          <p role="alert">草稿保存失败，请核对当前解析确认状态后重试。</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => saveOutlineEdit(key)}>重试保存草稿</Button>
            <Button onClick={() => discardOutlineEdit(key)}>
              放弃本次修改
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
