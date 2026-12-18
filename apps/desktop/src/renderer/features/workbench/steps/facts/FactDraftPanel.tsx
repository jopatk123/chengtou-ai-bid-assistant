import type {
  AdoptFactDraftRequest,
  FactDraftLibraryReview,
  RunFactDraftRequest,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import {
  factDraftOptions,
  factDraftProblems,
  factDraftRunMessage,
} from "../../../../queries/factDraft";
import { factSheetOptions } from "../../../../queries/factSheet";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { hasFactValue, servicePeriodLabels } from "@chengtou/contracts";

function LibraryReview({ review }: { review: FactDraftLibraryReview }) {
  const { company, certificates, performances, knowledge } = review;
  return (
    <>
      <div>
        <dt className="font-medium">资信库摘要</dt>
        <dd className="break-words text-fg-muted">
          {company?.name ?? "未包含企业名称"} · 资质 {certificates.length} 项 ·
          业绩 {performances.length} 项
          {certificates.map(({ name, category }, index) => (
            <p key={index}>
              {name}
              {category && " · " + category}
            </p>
          ))}
          {performances.map(({ projectName, completedAt }, index) => (
            <p key={index}>
              {projectName}
              {completedAt && " · " + completedAt}
            </p>
          ))}
        </dd>
      </div>
      <div>
        <dt className="font-medium">
          项目引用的知识片段（{knowledge.length}）
        </dt>
        <dd className="space-y-2 break-words text-fg-muted">
          {knowledge.map(
            (
              { documentTitle, heading, text, location, documentVersion },
              index,
            ) => (
              <div key={index}>
                <p>
                  {documentTitle}
                  {heading && " · " + heading} · v{documentVersion} · {location}
                </p>
                <p className="whitespace-pre-wrap">{text}</p>
              </div>
            ),
          )}
        </dd>
      </div>
    </>
  );
}

export function FactDraftPanel({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const options = factDraftOptions(projectId);
  const query = useQuery({
    ...options,
    refetchInterval: (state) =>
      state.state.data?.latest?.status === "running" ? 500 : false,
  });
  const sheetOptions = factSheetOptions(projectId);
  const sheet = useQuery(sheetOptions);
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const [confirmation, setConfirmation] = useState<{
    request: RunFactDraftRequest;
    model: string;
    baseUrl: string;
    review: FactDraftLibraryReview;
  } | null>(null);

  const run = useMutation({
    mutationFn: ({
      runId,
      reviewKey,
      settingsRevision,
    }: RunFactDraftRequest & { expectedVersion: number }) =>
      window.projects.runFactDraft(projectId, {
        runId,
        reviewKey,
        settingsRevision,
      }),
    onSuccess(result, request) {
      if (result.status === "stored" && result.run.status === "completed") {
        adopt.mutate({
          runId: request.runId,
          expectedVersion: request.expectedVersion,
          organize: true,
        });
      }
      if (result.status === "settings_changed")
        void client.invalidateQueries({ queryKey: textModelSettingsKey });
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: options.queryKey }),
        client.invalidateQueries({ queryKey: ["tasks"] }),
      ]),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => window.projects.cancelFactDraft(projectId, id),
    onSettled: () => client.invalidateQueries({ queryKey: options.queryKey }),
  });
  const adopt = useMutation({
    mutationFn: (request: AdoptFactDraftRequest) =>
      window.projects.adoptFactDraft(projectId, request),
    onSuccess(result) {
      if (result.status === "adopted" || result.status === "conflict")
        client.setQueryData(sheetOptions.queryKey, result.sheet);
    },
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: options.queryKey }),
        client.invalidateQueries({ queryKey: ["workbench", projectId] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
        client.invalidateQueries({ queryKey: ["tasks"] }),
      ]),
  });

  const state = query.data;
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const latest = state?.latest;
  const runningId = run.isPending
    ? run.variables?.runId
    : latest?.status === "running"
      ? latest.id
      : undefined;
  const draft = state?.findings === "current" ? state.draft : undefined;
  const candidates = draft?.groups.flatMap(({ items }) => items) ?? [];
  const ready = !!state?.basisKey && !!sheet.data;
  const requestProblem =
    run.data && run.data.status !== "stored"
      ? factDraftProblems[run.data.status]
      : undefined;
  const adoptResult = adopt.data;

  function openConfirmation() {
    if (!config || !state?.basisKey || !state.libraryReview) return;
    setConfirmation({
      request: {
        runId: crypto.randomUUID(),
        reviewKey: state.basisKey,
        settingsRevision: config.revision,
      },
      model: config.model.model,
      baseUrl: config.model.baseUrl,
      review: state.libraryReview,
    });
  }

  const differences = candidates.flatMap((c) => {
    if (
      c.category === "person" ||
      c.category === "price" ||
      servicePeriodLabels.some((label) => label === c.label) ||
      !hasFactValue(c.value)
    )
      return [];
    const previous = sheet.data?.items.find(
      (i) => i.label === c.label && hasFactValue(i.value),
    );
    return previous && previous.value !== c.value
      ? [
          `${c.label} · 当前：${previous.value}；候选：${c.value}（${c.sourceNote}）`,
        ]
      : [];
  });
  return (
    <Section
      title="AI 起草"
      description="起草完成后自动补入事实表草稿，保留已有取值。人员要求单独核对。"
      actions={
        <div className="flex items-center gap-2">
          {candidates.length > 0 && (
            <Badge tone="pending">{candidates.length} 条候选</Badge>
          )}
          <Button
            size="sm"
            variant="primary"
            icon={Sparkles}
            disabled={
              !ready ||
              !config ||
              settings.isFetching ||
              !!runningId ||
              adopt.isPending
            }
            onClick={openConfirmation}
          >
            {draft ? "重新起草" : "起草事实"}
          </Button>
          {runningId && (
            <Button
              size="sm"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(runningId)}
            >
              取消起草
            </Button>
          )}
          {draft && (
            <details>
              <summary className="cursor-pointer text-sm">更多操作</summary>
              <Button
                size="sm"
                disabled={!sheet.data || adopt.isPending || !!runningId}
                onClick={() =>
                  sheet.data &&
                  adopt.mutate({
                    runId: draft.runId,
                    expectedVersion: sheet.data.version,
                    organize: true,
                  })
                }
              >
                重新合并缺项
              </Button>
            </details>
          )}
        </div>
      }
    >
      {query.isError ? (
        <p role="alert">无法读取起草状态，请重试。</p>
      ) : !state ? (
        <p role="status">正在读取起草状态…</p>
      ) : (
        <div className="space-y-3">
          {state.basis === "outline_required" && (
            <p className="text-sm text-fg-muted">
              起草依据尚未就绪：需先完成一级目录确认，且招标解析结果不在待复核状态。
            </p>
          )}
          {state.basis === "stale" && (
            <p className="text-sm text-fg-muted">
              起草依据尚未就绪：需先完成招标解析确认，且解析结果不在待复核状态。
            </p>
          )}
          {state.findings === "none" && state.basis === "ready" && (
            <p className="text-sm text-fg-muted">
              尚未起草。发送前可核对资信库摘要和项目引用的知识片段。已有事实表内容不发送。
            </p>
          )}
          {state.findings === "stale" && state.basis === "ready" && (
            <p className="text-sm text-stale-fg">
              起草依据已变化，之前的候选不再适用，请重新起草。
            </p>
          )}
          {draft && (
            <>
              <p className="text-sm text-fg-muted">
                {formatDateTime(draft.draftedAt)} 由 {draft.model} 完成起草。
              </p>
              {differences.length > 0 && (
                <details open>
                  <summary>
                    保留了 {differences.length} 项不同的现有取值
                  </summary>
                  {differences.map((line, i) => (
                    <p key={i} className="text-sm break-words">
                      {line}
                    </p>
                  ))}
                </details>
              )}
            </>
          )}
          <div className="space-y-1 text-sm text-fg-muted">
            {state.librarySummary.company ||
            state.librarySummary.certificates > 0 ||
            state.librarySummary.performances > 0 ? (
              <p>
                材料含资信库摘要：
                {state.librarySummary.company ? "企业名称" : "未填企业信息"} ·
                资质 {state.librarySummary.certificates} 项 · 业绩{" "}
                {state.librarySummary.performances} 项
              </p>
            ) : null}
            {!!state.libraryReview?.knowledge.length && (
              <p>
                材料含项目引用的知识片段 {state.libraryReview.knowledge.length}{" "}
                条。
              </p>
            )}
            {state.excludedSensitive > 0 && (
              <p>
                材料中 {state.excludedSensitive}{" "}
                条含证件号、联系方式或财务信息的内容未发送给模型。
              </p>
            )}
            {runningId && <p role="status">正在整理事实…</p>}
            {!runningId && latest && latest.status !== "completed" && (
              <p role="status">{factDraftRunMessage(latest)}</p>
            )}
            {requestProblem && (
              <p role="alert" className="text-failed-fg">
                {requestProblem}
              </p>
            )}
            {adoptResult?.status === "adopted" && (
              <p role="status">
                已整理到草稿：新增 {adoptResult.added} 条，补全缺值{" "}
                {adoptResult.filled} 条，跳过 {adoptResult.skipped} 条。
              </p>
            )}
            {adoptResult?.status === "conflict" && (
              <p role="alert" className="text-stale-fg">
                事实表已被更新，本次未采用任何候选。已按最新版本刷新，请核对后在更多操作中重新合并缺项。
              </p>
            )}
            {adoptResult?.status === "input_changed" && (
              <p role="alert" className="text-stale-fg">
                起草依据已变化，候选不再适用，请重新起草。
              </p>
            )}
            {adoptResult?.status === "not_found" && (
              <p role="alert" className="text-stale-fg">
                该次起草记录已不存在，请重新起草。
              </p>
            )}
            {(run.isError || cancel.isError || adopt.isError) && (
              <p role="alert" className="text-failed-fg">
                暂时无法执行起草操作，请重试。
              </p>
            )}
          </div>
        </div>
      )}
      <Dialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmation(null);
        }}
        title="发送招标要求并起草事实"
        description="将发送项目信息、交货和服务要求、评分要求、响应文件要求、项目概述、目录（如有）、缺值方式及下列资料。事实表内容、知识文档版号和原件位置留在本机。"
        wide
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !sheet.data ||
                !confirmation ||
                confirmation.request.reviewKey !== state?.basisKey ||
                confirmation.request.settingsRevision !== config?.revision
              }
              onClick={() => {
                if (!confirmation) return;
                if (sheet.data)
                  run.mutate({
                    ...confirmation.request,
                    expectedVersion: sheet.data.version,
                  });
                setConfirmation(null);
              }}
            >
              发送并起草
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
            <LibraryReview review={confirmation.review} />
          </dl>
        )}
      </Dialog>
    </Section>
  );
}
