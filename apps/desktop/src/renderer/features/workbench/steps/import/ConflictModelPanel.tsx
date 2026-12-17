import type { RunSourceConflictModelRequest } from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { formatBytes, formatDateTime } from "../../../../lib/format";
import {
  conflictModelProblems,
  conflictModelRunMessage,
  sourceConflictModelMaterialOptions,
  sourceConflictModelOptions,
} from "../../../../queries/sourceConflictModel";
import { textModelSettingsKey } from "../../../../queries/textModel";

/**
 * 模型补充识别（FR-IMP-07）：本地规则只认条款号和改动关键词，
 * 模型补充识别其余补遗块；结果逐条按材料复核后才并入对照清单，不改写任何原文。
 */
export function ConflictModelPanel({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const options = sourceConflictModelOptions(projectId);
  const query = useQuery({
    ...options,
    refetchInterval: (state) =>
      state.state.data?.latest?.status === "running" ? 500 : false,
  });
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    refetchOnMount: "always",
  });
  const [confirmation, setConfirmation] = useState<{
    request: RunSourceConflictModelRequest;
    model: string;
    baseUrl: string;
  } | null>(null);
  const material = useQuery({
    ...sourceConflictModelMaterialOptions(projectId),
    enabled: confirmation !== null,
  });

  const run = useMutation({
    mutationFn: (request: RunSourceConflictModelRequest) =>
      window.projects.detectConflicts(projectId, request),
    onSuccess(result) {
      if (result.status === "settings_changed")
        void client.invalidateQueries({ queryKey: textModelSettingsKey });
    },
    onSettled: () =>
      Promise.all([
        // 识别结果并入补遗对照，导入步骤和任务中心都要重新读取。
        client.invalidateQueries({ queryKey: ["workbench", projectId] }),
        client.invalidateQueries({ queryKey: ["tasks"] }),
      ]),
  });
  const cancel = useMutation({
    mutationFn: (id: string) =>
      window.projects.cancelConflictDetection(projectId, id),
    onSettled: () => client.invalidateQueries({ queryKey: options.queryKey }),
  });

  const state = query.data;
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const latest = state?.latest;
  const runningId = run.isPending
    ? run.variables?.runId
    : latest?.status === "running"
      ? latest.id
      : undefined;
  const identified = state?.findings === "current" ? state.identified : [];
  const ready = state?.basis === "ready" && !!config;
  const requestProblem =
    run.data && run.data.status !== "stored"
      ? conflictModelProblems[run.data.status]
      : undefined;
  const preview = material.data;
  // 材料与依据同源；读取到的指纹与确认时的依据不一致时不让发送。
  const materialCurrent =
    preview?.status === "ready" &&
    preview.reviewKey === confirmation?.request.reviewKey;

  function openConfirmation() {
    if (!config || state?.basis !== "ready") return;
    setConfirmation({
      request: {
        runId: crypto.randomUUID(),
        reviewKey: state.basisKey!,
        settingsRevision: config.revision,
      },
      model: config.model.model,
      baseUrl: config.model.baseUrl,
    });
  }

  if (
    !runningId &&
    !query.isError &&
    state?.basis === "nothing_to_review" &&
    !identified.length
  )
    return null;
  return (
    <Section
      title="AI 补充识别"
      description="查找遗漏的变更和出处。发送前可核对材料，识别后请逐条确认。"
      actions={
        <div className="flex items-center gap-2">
          {identified.length > 0 && (
            <Badge tone="stale">{identified.length} 条模型识别</Badge>
          )}
          <Button
            size="sm"
            variant="primary"
            icon={Sparkles}
            disabled={!ready || settings.isFetching || !!runningId}
            onClick={openConfirmation}
          >
            {identified.length > 0 || state?.findings === "stale"
              ? "重新识别"
              : "识别补遗条款"}
          </Button>
          {runningId && (
            <Button
              size="sm"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(runningId)}
            >
              取消识别
            </Button>
          )}
        </div>
      }
    >
      {query.isError ? (
        <p role="alert">无法读取识别状态，请重试。</p>
      ) : !state ? (
        <p role="status">正在读取识别状态…</p>
      ) : (
        <div className="space-y-3">
          {state.basis === "sources_required" && (
            <p className="text-sm text-fg-muted">
              转换招标文件原文后才可识别补遗条款。
            </p>
          )}
          {state.basis === "no_addenda" && (
            <p className="text-sm text-fg-muted">
              当前没有补遗或澄清文件，无需识别。
            </p>
          )}
          {state.basis === "nothing_to_review" && (
            <p className="text-sm text-fg-muted">
              本地规则已识别全部补遗条款，无需模型补充。
            </p>
          )}
          {state.basis === "ready" && state.findings === "none" && (
            <p className="text-sm text-fg-muted">
              尚有 {state.reviewBlocks}{" "}
              条补遗块待识别。识别时只发送这些补遗块和候选原文，不发送凭据。
            </p>
          )}
          {state.findings === "stale" && (
            <p className="text-sm text-stale-fg">
              源文件或角色已变化，之前的识别结果不再适用，请重新识别。
            </p>
          )}
          {identified.length > 0 && (
            <p className="text-sm text-fg-muted">
              {latest?.finishedAt && (
                <>
                  {formatDateTime(latest.finishedAt)} 由 {latest.model}{" "}
                  完成识别，
                </>
              )}
              共补充 {identified.length} 条条款，已并入下方对照清单并标为「AI
              识别」。
            </p>
          )}
          {state.findings === "current" &&
            identified.length === 0 &&
            latest?.finishedAt && (
              <p className="text-sm text-fg-muted">
                {formatDateTime(latest.finishedAt)} 由 {latest.model}{" "}
                完成识别，没有需要补充的条款。
              </p>
            )}
          <div className="space-y-1 text-sm text-fg-muted">
            {state.excludedSensitive > 0 && (
              <p>
                材料中 {state.excludedSensitive}{" "}
                个含证件号、联系方式或财务信息的内容未发送给模型。
              </p>
            )}
            {runningId && <p role="status">正在识别补遗里的改动条款…</p>}
            {!runningId && latest && latest.status !== "completed" && (
              <p role="status">{conflictModelRunMessage(latest)}</p>
            )}
            {requestProblem && (
              <p role="alert" className="text-failed-fg">
                {requestProblem}
              </p>
            )}
            {(run.isError || cancel.isError) && (
              <p role="alert" className="text-failed-fg">
                暂时无法执行识别操作，请重试。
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
        title="发送补遗与原文并识别条款"
        description="将待识别的补遗块和候选原文发送到已配置的模型服务；含证件号、联系方式或财务标注的块不会发送。"
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !confirmation ||
                confirmation.request.reviewKey !== state?.basisKey ||
                confirmation.request.settingsRevision !== config?.revision ||
                !materialCurrent
              }
              onClick={() => {
                if (!confirmation) return;
                run.mutate(confirmation.request);
                setConfirmation(null);
              }}
            >
              发送并识别
            </Button>
          </>
        }
      >
        {confirmation && (
          <div className="space-y-3 text-sm">
            <dl className="space-y-2">
              <div>
                <dt className="font-medium">服务地址</dt>
                <dd className="break-all text-fg-muted">
                  {confirmation.baseUrl}
                </dd>
              </div>
              <div>
                <dt className="font-medium">模型</dt>
                <dd className="break-all text-fg-muted">
                  {confirmation.model}
                </dd>
              </div>
            </dl>
            {material.isError ? (
              <p role="alert" className="text-failed-fg">
                无法读取送检材料，请关闭后重试。
              </p>
            ) : !preview ? (
              <p role="status" className="text-fg-muted">
                正在读取送检材料…
              </p>
            ) : preview.status === "blocked" ? (
              <p role="alert" className="text-failed-fg">
                {conflictModelProblems[preview.reason]}
              </p>
            ) : (
              <dl className="space-y-2">
                <div>
                  <dt className="font-medium">待识别的补遗块</dt>
                  <dd className="text-fg-muted tabular-nums">
                    {preview.data.addenda.length} 条
                  </dd>
                </div>
                <div>
                  <dt className="font-medium">候选原文块</dt>
                  <dd className="text-fg-muted tabular-nums">
                    {preview.data.originals.length} 条
                  </dd>
                </div>
                <div>
                  <dt className="font-medium">材料大小</dt>
                  <dd className="text-fg-muted tabular-nums">
                    {formatBytes(preview.materialBytes)}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        )}
      </Dialog>
    </Section>
  );
}
