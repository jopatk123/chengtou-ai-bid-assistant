import type {
  AdoptModelSectionRequest,
  GenerateSectionModelRequest,
  GenerateSectionModelResult,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import {
  sectionModelRunMessage,
  sectionModelRunKey,
  textModelSettingsKey,
} from "../../../../queries/textModel";
import { SourceRef } from "../../SourceRef";
import { SectionBodyPreview } from "./SectionBodyPreview";

const problems: Record<
  Exclude<GenerateSectionModelResult, { status: "stored" }>["status"],
  string
> = {
  input_changed: "本章材料已有变化，请重新核对后再发送。",
  settings_changed: "模型配置已有变化，请核对最新配置后再发送。",
  model_unavailable: "请先在设置中保存文本模型。",
  already_running: "本章已有模型请求正在运行。",
  invalid_request: "本次请求无效，请刷新材料后重试。",
  request_limit: "本章请求超出文本模型调用上限。",
  sensitive_material: "本章材料包含与当前凭据匹配的内容，请核对后重新生成。",
};

export function SectionModelRunPanel({
  projectId,
  chapterId,
  reviewKey,
  reloadMaterial,
  onNext,
  expanded,
}: {
  projectId: string;
  chapterId: string;
  reviewKey?: string;
  reloadMaterial: () => void;
  onNext?: () => void;
  expanded: boolean;
}) {
  const client = useQueryClient();
  const key = [...sectionModelRunKey(projectId, chapterId), reviewKey];
  const [adoptRequest, setAdoptRequest] =
    useState<AdoptModelSectionRequest | null>(null);
  const [confirmation, setConfirmation] = useState<{
    request: GenerateSectionModelRequest;
    model: string;
    baseUrl: string;
  } | null>(null);
  const [compare, setCompare] = useState(false);
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const generate = useMutation({
    mutationFn: (request: GenerateSectionModelRequest) =>
      window.projects.generateSectionModel(projectId, chapterId, request),
    onSuccess(result) {
      if (result.status === "input_changed") reloadMaterial();
      if (result.status === "settings_changed")
        void client.invalidateQueries({ queryKey: textModelSettingsKey });
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({
          queryKey: sectionModelRunKey(projectId, chapterId),
        }),
        client.invalidateQueries({
          queryKey: ["section-batch-preview", projectId],
        }),
        client.invalidateQueries({ queryKey: ["workbench", projectId] }),
        client.invalidateQueries({ queryKey: ["tasks"] }),
      ]),
  });
  const state = useQuery({
    queryKey: key,
    queryFn: () => window.projects.readSectionModelRun(projectId, chapterId),
    refetchOnMount: "always",
    refetchInterval: (query) =>
      generate.isPending || query.state.data?.latest?.status === "running"
        ? 500
        : false,
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      window.projects.cancelSectionModel(projectId, chapterId, id),
    onSettled: () =>
      client.invalidateQueries({
        queryKey: sectionModelRunKey(projectId, chapterId),
      }),
  });

  const candidate = state.data?.candidate;
  const draftKey = ["sectionDraft", projectId, chapterId];
  const draft = useQuery({
    queryKey: draftKey,
    queryFn: () => window.projects.readSectionDraft(projectId, chapterId),
    enabled: !!candidate && !candidate.needsReview,
    refetchOnMount: "always",
  });
  const adopt = useMutation({
    mutationFn: (request: AdoptModelSectionRequest) =>
      window.projects.adoptSectionModel(projectId, chapterId, request),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: draftKey }),
        client.invalidateQueries({
          queryKey: ["section-batch-preview", projectId],
        }),
        client.invalidateQueries({ queryKey: ["workbench", projectId] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
        client.invalidateQueries({ queryKey: ["localDraftExport", projectId] }),
        client.invalidateQueries({
          queryKey: sectionModelRunKey(projectId, chapterId),
        }),
      ]),
  });
  const adopted = draft.data?.adopted;
  const alreadyAdopted =
    adopted?.candidate.origin === "text_model" &&
    adopted.candidate.modelRunId === candidate?.id;
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const latest = state.data?.latest;
  const runningId = generate.isPending
    ? generate.variables?.runId
    : latest?.status === "running"
      ? latest.id
      : undefined;
  const requestProblem =
    generate.data && generate.data.status !== "stored"
      ? problems[generate.data.status]
      : undefined;

  function openConfirmation() {
    if (!config || !reviewKey) return;
    setConfirmation({
      request: {
        runId: crypto.randomUUID(),
        reviewKey,
        settingsRevision: config.revision,
      },
      model: config.model.model,
      baseUrl: config.model.baseUrl,
    });
  }

  return (
    <div className="mt-4 space-y-3 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={
            !reviewKey ||
            !config ||
            settings.isFetching ||
            !!runningId ||
            state.isPending
          }
          onClick={openConfirmation}
        >
          {candidate ? "重新生成模型候选" : "生成模型候选"}
        </Button>
        {runningId && (
          <Button
            disabled={cancel.isPending}
            onClick={() => cancel.mutate(runningId)}
          >
            取消生成
          </Button>
        )}
      </div>
      {!config && !settings.isPending && (
        <p className="text-sm text-fg-muted">请先在设置中保存文本模型。</p>
      )}
      {(generate.isError || state.isError || requestProblem) && (
        <p role="alert" className="text-sm text-failed-fg">
          {requestProblem ?? "暂时无法读取或执行单节模型请求，请重试。"}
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
            ? "正在生成候选正文…"
            : latest && sectionModelRunMessage(latest)}
        </p>
      )}
      {candidate && (!alreadyAdopted || expanded) && (
        <div className="space-y-2 rounded-lg border border-line bg-subtle p-3">
          <h4 className="text-sm font-semibold text-fg">模型候选正文</h4>
          {candidate.needsReview && (
            <p className="text-sm text-stale-fg">依据已变化，候选待复核。</p>
          )}
          {adopted && !alreadyAdopted && (
            <Button
              size="sm"
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
            >
              {compare ? "收起对比" : "对比当前正文"}
            </Button>
          )}
          <div
            className={
              compare && adopted && !alreadyAdopted
                ? "grid grid-cols-2 gap-3"
                : ""
            }
          >
            {compare && adopted && !alreadyAdopted && (
              <div className="min-w-0 break-words">
                <h5>当前正文</h5>
                {adopted.body.blocks ? (
                  <SectionBodyPreview blocks={adopted.body.blocks} />
                ) : (
                  adopted.body.paragraphs.map((text, i) => (
                    <p key={i}>{text}</p>
                  ))
                )}
              </div>
            )}
            <div className="min-w-0">
              {compare && adopted && !alreadyAdopted && <h5>新候选</h5>}
              <SectionBodyPreview blocks={candidate.blocks} />
            </div>
          </div>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label="模型候选出处"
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
              (adopted ? setAdoptRequest : adopt.mutate)({
                candidateId: candidate.id,
                expectedBodyId: adopted?.body.id ?? null,
              })
            }
          >
            {alreadyAdopted ? "此模型候选已采用" : "采用模型候选"}
          </Button>
          {onNext && !adopted && draft.data && !candidate.needsReview && (
            <Button
              size="sm"
              variant="primary"
              disabled={!reviewKey || draft.isFetching || adopt.isPending}
              onClick={() =>
                adopt.mutate(
                  { candidateId: candidate.id, expectedBodyId: null },
                  { onSuccess: onNext },
                )
              }
            >
              采用并继续
            </Button>
          )}
          {adopt.isError && (
            <p role="alert" className="text-sm text-failed-fg">
              候选或当前正文已有变化。请核对后重新采用。
            </p>
          )}
        </div>
      )}
      <Dialog
        open={adoptRequest !== null}
        onOpenChange={(open) => {
          if (!open) setAdoptRequest(null);
        }}
        title="采用模型候选"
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
        title="发送本章材料并生成候选"
        description="将本节写作计划、确认值与原文摘录发送到已配置的模型服务。"
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !confirmation ||
                confirmation.request.reviewKey !== reviewKey ||
                confirmation.request.settingsRevision !== config?.revision
              }
              onClick={() => {
                if (!confirmation) return;
                generate.mutate(confirmation.request);
                setConfirmation(null);
              }}
            >
              发送并生成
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
          </dl>
        )}
      </Dialog>
    </div>
  );
}
