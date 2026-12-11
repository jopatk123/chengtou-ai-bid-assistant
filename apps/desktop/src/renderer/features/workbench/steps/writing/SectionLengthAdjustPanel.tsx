import type {
  AdjustSectionLengthRequest,
  AdoptModelSectionRequest,
  SectionLengthDirection,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { Segmented } from "../../../../components/Tabs";
import {
  lengthAdjustProblem,
  sectionLengthAdjustKey,
  sectionLengthBlockerMessages,
  sectionLengthDirectionLabel,
  sectionLengthDirections,
  sectionLengthMaterialKey,
  sectionLengthRunMessage,
} from "../../../../queries/sectionLength";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { SourceRef } from "../../SourceRef";
import { SectionBodyPreview } from "./SectionBodyPreview";
import { SectionLengthMaterialView } from "./SectionLengthMaterialView";

/**
 * 字数调整（FR-WRT-06）：在已采用正文的基础上扩写或压缩。
 * 调整依据是当前正文，候选须用户核对后采用；采用后原正文保留为历史版本。
 */
export function SectionLengthAdjustPanel({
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
  const [direction, setDirection] = useState<SectionLengthDirection>("expand");
  const [confirmation, setConfirmation] = useState<{
    request: AdjustSectionLengthRequest;
    model: string;
    baseUrl: string;
  } | null>(null);
  const [adoptRequest, setAdoptRequest] =
    useState<AdoptModelSectionRequest | null>(null);

  const adjustKey = sectionLengthAdjustKey(projectId, chapterId);
  const materialKey = sectionLengthMaterialKey(projectId, chapterId, direction);
  const draftKey = ["sectionDraft", projectId, chapterId];

  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const adjust = useMutation({
    mutationFn: (request: AdjustSectionLengthRequest) =>
      window.projects.adjustLength(projectId, chapterId, request),
    onSuccess(result) {
      if (result.status === "settings_changed")
        void client.invalidateQueries({ queryKey: textModelSettingsKey });
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: adjustKey }),
        client.invalidateQueries({ queryKey: materialKey }),
        client.invalidateQueries({ queryKey: ["tasks"] }),
      ]),
  });
  const state = useQuery({
    queryKey: [...adjustKey, outlineConfirmationId],
    queryFn: () => window.projects.readLengthAdjust(projectId, chapterId),
    refetchOnMount: "always",
    refetchInterval: (query) =>
      adjust.isPending || query.state.data?.latest?.status === "running"
        ? 500
        : false,
  });
  const material = useQuery({
    queryKey: [...materialKey, outlineConfirmationId],
    queryFn: () =>
      window.projects.readLengthMaterial(projectId, chapterId, direction),
    enabled: state.data?.basis === "ready" && !refreshingOutline,
    refetchOnMount: "always",
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      window.projects.cancelLengthAdjust(projectId, chapterId, id),
    onSettled: () => client.invalidateQueries({ queryKey: adjustKey }),
  });

  const candidate = state.data?.candidate;
  const draft = useQuery({
    queryKey: draftKey,
    queryFn: () => window.projects.readSectionDraft(projectId, chapterId),
    enabled: !!candidate,
    refetchOnMount: "always",
  });
  const adopt = useMutation({
    mutationFn: (request: AdoptModelSectionRequest) =>
      window.projects.adoptLengthAdjust(projectId, chapterId, request),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: draftKey }),
        client.invalidateQueries({ queryKey: ["workbench", projectId] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
        client.invalidateQueries({ queryKey: ["localDraftExport", projectId] }),
        client.invalidateQueries({ queryKey: adjustKey }),
        client.invalidateQueries({ queryKey: materialKey }),
      ]),
  });

  const adopted = draft.data?.adopted;
  const alreadyAdopted =
    adopted?.candidate.origin === "text_model" &&
    adopted.candidate.modelRunId === candidate?.id;
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const latest = state.data?.latest;
  const runningId = adjust.isPending
    ? adjust.variables?.runId
    : latest?.status === "running"
      ? latest.id
      : undefined;
  const review =
    !refreshingOutline && !material.isFetching && !material.isError
      ? material.data
      : undefined;
  const reviewKey = review?.status === "ready" ? review.reviewKey : undefined;
  const busy =
    refreshingOutline ||
    settings.isFetching ||
    state.isFetching ||
    material.isFetching ||
    !!runningId;
  const requestProblem =
    adjust.data && adjust.data.status !== "stored"
      ? lengthAdjustProblem(adjust.data)
      : undefined;

  function openConfirmation() {
    if (!config || !reviewKey) return;
    setConfirmation({
      request: {
        runId: crypto.randomUUID(),
        reviewKey,
        settingsRevision: config.revision,
        direction,
      },
      model: config.model.model,
      baseUrl: config.model.baseUrl,
    });
  }

  return (
    <Section
      title="字数调整"
      description="在已采用正文的基础上扩写或压缩。候选核对后再采用，原正文保留为历史版本。"
      actions={
        <Segmented
          label="调整方向"
          value={direction}
          options={sectionLengthDirections.map(
            ({ direction: value, label }) => ({
              value,
              label,
            }),
          )}
          onChange={setDirection}
        />
      }
    >
      {state.isError && !state.data ? (
        <p role="alert" className="text-sm text-failed-fg">
          暂时无法读取字数调整状态，请重试。
        </p>
      ) : !state.data ? (
        <p role="status" className="text-sm text-fg-muted">
          正在读取字数调整状态…
        </p>
      ) : state.data.basis !== "ready" ? (
        <p role="status" className="text-sm text-fg-muted">
          {sectionLengthBlockerMessages[state.data.basis]}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={!reviewKey || !config || busy}
              onClick={openConfirmation}
            >
              {candidate ? "重新调整字数" : "调整字数"}
            </Button>
            {runningId && (
              <Button
                disabled={cancel.isPending}
                onClick={() => cancel.mutate(runningId)}
              >
                取消调整
              </Button>
            )}
          </div>
          {!config && !settings.isPending && (
            <p className="text-sm text-fg-muted">请先在设置中保存文本模型。</p>
          )}
          {material.isError ? (
            <p role="alert" className="text-sm text-failed-fg">
              暂时无法读取本章拟发送材料，请重试。
            </p>
          ) : review?.status === "blocked" ? (
            <p role="status" className="text-sm text-fg-muted">
              {sectionLengthBlockerMessages[review.reason]}
            </p>
          ) : review ? (
            <details>
              <summary className="cursor-pointer text-sm text-fg-muted">
                查看拟发送材料（当前 {review.data.currentWords} 字，目标{" "}
                {review.data.targetWords} 字）
              </summary>
              <div className="mt-3">
                <SectionLengthMaterialView result={review} />
              </div>
            </details>
          ) : (
            <p role="status" className="text-sm text-fg-muted">
              正在核对拟发送材料…
            </p>
          )}
          {(adjust.isError || state.isError || requestProblem) && (
            <p role="alert" className="text-sm text-failed-fg">
              {requestProblem ?? "暂时无法执行字数调整，请重试。"}
            </p>
          )}
          {cancel.data === false && runningId && (
            <p role="status" className="text-sm text-fg-muted">
              请求状态已变化，正在核对。
            </p>
          )}
          {(runningId || latest) && (
            <p role="status" className="text-sm text-fg-muted">
              {runningId
                ? "正在调整字数…"
                : latest && sectionLengthRunMessage(latest)}
            </p>
          )}
          {candidate && (
            <div className="space-y-2 rounded-lg border border-line bg-subtle p-3">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-semibold text-fg">调整后的候选</h4>
                <Badge tone="neutral">
                  {sectionLengthDirectionLabel(candidate.direction)}
                </Badge>
                <span className="text-sm tabular-nums text-fg-muted">
                  {candidate.currentWords} 字 → {candidate.words} 字
                </span>
              </div>
              {alreadyAdopted ? (
                <Badge tone="done">此候选已采用</Badge>
              ) : (
                candidate.needsReview && (
                  <p className="text-sm text-stale-fg">
                    依据或当前正文已变化，候选待复核。
                  </p>
                )
              )}
              <SectionBodyPreview blocks={candidate.blocks} />
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="调整候选出处"
              >
                {candidate.citations.map(({ id, source }) => (
                  <SourceRef key={id} target={source} />
                ))}
              </div>
              <Button
                size="sm"
                disabled={
                  !reviewKey ||
                  candidate.needsReview ||
                  alreadyAdopted ||
                  !draft.data ||
                  draft.isFetching ||
                  adopt.isPending
                }
                onClick={() =>
                  setAdoptRequest({
                    candidateId: candidate.id,
                    expectedBodyId: adopted?.body.id ?? null,
                  })
                }
              >
                {alreadyAdopted ? "此候选已采用" : "采用调整后的正文"}
              </Button>
              {adopt.isError && (
                <p role="alert" className="text-sm text-failed-fg">
                  候选或当前正文已有变化。请核对后重新采用。
                </p>
              )}
            </div>
          )}
        </div>
      )}
      <Dialog
        open={adoptRequest !== null}
        onOpenChange={(open) => {
          if (!open) setAdoptRequest(null);
        }}
        title="采用调整后的正文"
        description="采用后将此候选设为当前正文。原有正文和已导出文件会保留。"
        footer={
          <>
            <Button onClick={() => setAdoptRequest(null)}>返回复核</Button>
            <Button
              variant="primary"
              disabled={
                !reviewKey ||
                candidate?.needsReview ||
                candidate?.id !== adoptRequest?.candidateId
              }
              onClick={() => {
                if (!adoptRequest) return;
                adopt.mutate(adoptRequest);
                setAdoptRequest(null);
              }}
            >
              确认采用
            </Button>
          </>
        }
      >
        <p className="text-sm text-fg-muted">
          {adoptRequest?.expectedBodyId
            ? "本节已有正文，采用会切换当前正文版本。"
            : "本节尚无已采用正文。"}
        </p>
      </Dialog>
      <Dialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmation(null);
        }}
        title="发送当前正文并调整字数"
        description="将本章已采用正文、写作计划、确认值与原文摘录发送到已配置的模型服务。"
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !confirmation ||
                confirmation.request.reviewKey !== reviewKey ||
                confirmation.request.settingsRevision !== config?.revision ||
                confirmation.request.direction !== direction
              }
              onClick={() => {
                if (!confirmation) return;
                adjust.mutate(confirmation.request);
                setConfirmation(null);
              }}
            >
              发送并调整
            </Button>
          </>
        }
      >
        {confirmation && (
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="font-medium">服务地址</dt>
              <dd className="break-all text-fg-muted">
                {confirmation.baseUrl}
              </dd>
            </div>
            <div>
              <dt className="font-medium">模型</dt>
              <dd className="break-all text-fg-muted">{confirmation.model}</dd>
            </div>
            <div>
              <dt className="font-medium">调整方向</dt>
              <dd className="text-fg-muted">
                {sectionLengthDirectionLabel(confirmation.request.direction)}
              </dd>
            </div>
          </dl>
        )}
      </Dialog>
    </Section>
  );
}
