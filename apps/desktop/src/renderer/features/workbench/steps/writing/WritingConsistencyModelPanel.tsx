import type { RunConsistencyModelRequest } from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { textModelSettingsKey } from "../../../../queries/textModel";
import {
  consistencyModelProblems,
  consistencyModelRunMessage,
  writingConsistencyModelOptions,
} from "../../../../queries/writingConsistencyModel";
import { useNavigation } from "../../../../stores/navigation";
import { useWorkbench } from "../../../../queries/projects";
import { ConsistencyIssueList } from "./ConsistencyIssueList";

/**
 * 模型补充识别（FR-WRT-08）：程序只认「标签：值」式陈述，散文里的口径由模型补充识别；
 * 结果逐条按材料复核后才列出，不改写正文，也不覆盖程序核对的冲突。
 */
export function WritingConsistencyModelPanel({
  projectId,
}: {
  projectId: string;
}) {
  const client = useQueryClient();
  const navigate = useNavigation((state) => state.navigate);
  const tenderKind = useWorkbench(projectId).data?.tenderKind ?? "service";
  const options = writingConsistencyModelOptions(projectId);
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
    request: RunConsistencyModelRequest;
    model: string;
    baseUrl: string;
  } | null>(null);

  const run = useMutation({
    mutationFn: (request: RunConsistencyModelRequest) =>
      window.projects.runConsistencyModel(projectId, request),
    onSuccess(result) {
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
    mutationFn: (id: string) =>
      window.projects.cancelConsistencyModel(projectId, id),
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
  const issues = state?.findings === "current" ? state.issues : [];
  const ready = state?.basis === "ready" && !!config;
  const requestProblem =
    run.data && run.data.status !== "stored"
      ? consistencyModelProblems[run.data.status]
      : undefined;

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

  return (
    <Section
      title="AI 补充识别"
      description="模型补充识别散文里的口径冲突；结果逐条按材料复核后才列出，不改写正文。"
      actions={
        <div className="flex items-center gap-2">
          {issues.length > 0 && (
            <Badge tone="stale">{issues.length} 处模型识别</Badge>
          )}
          <Button
            size="sm"
            variant="primary"
            icon={Sparkles}
            disabled={!ready || settings.isFetching || !!runningId}
            onClick={openConfirmation}
          >
            {issues.length > 0 || state?.findings === "stale"
              ? "重新识别"
              : "识别散文口径"}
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
          {state.basis === "outline_required" && (
            <p className="text-sm text-fg-muted">
              确认一级目录后才可识别散文中的口径冲突。
            </p>
          )}
          {state.basis === "no_sections" && (
            <p className="text-sm text-fg-muted">
              还没有可核对的正文：需先采用正文，且正文不含待复核状态。
            </p>
          )}
          {state.basis === "ready" && state.findings === "none" && (
            <p className="text-sm text-fg-muted">
              尚未识别。识别时只发送已确认台账和已采用正文，不发送事实表内容和凭据。
            </p>
          )}
          {state.findings === "stale" && (
            <p className="text-sm text-stale-fg">
              台账或正文已变化，之前的识别结果不再适用，请重新识别。
            </p>
          )}
          {issues.length > 0 && (
            <>
              {latest?.finishedAt && (
                <p className="text-sm text-fg-muted">
                  {formatDateTime(latest.finishedAt)} 由 {latest.model}{" "}
                  完成识别。
                </p>
              )}
              <ConsistencyIssueList
                issues={issues}
                source="模型识别"
                tenderKind={tenderKind}
                onOpen={(issue) =>
                  navigate({
                    name: "workbench",
                    projectId,
                    step: "writing",
                    chapterId: issue.chapterId,
                  })
                }
              />
            </>
          )}
          <div className="space-y-1 text-sm text-fg-muted">
            {state.excludedSensitive > 0 && (
              <p>
                材料中 {state.excludedSensitive}{" "}
                条含证件号、联系方式或财务信息的内容未发送给模型。
              </p>
            )}
            {runningId && <p role="status">正在识别散文中的口径冲突…</p>}
            {!runningId && latest && latest.status !== "completed" && (
              <p role="status">{consistencyModelRunMessage(latest)}</p>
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
        title="发送台账与正文并识别冲突"
        description="将已确认台账和已采用正文发送到已配置的模型服务；含证件号、联系方式或财务标注的条目不会发送。"
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !confirmation ||
                confirmation.request.reviewKey !== state?.basisKey ||
                confirmation.request.settingsRevision !== config?.revision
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
    </Section>
  );
}
