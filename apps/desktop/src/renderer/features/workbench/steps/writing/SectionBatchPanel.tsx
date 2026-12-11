import type {
  SectionBatchCandidate,
  SectionBatchItem,
  SectionBatchState,
  StartSectionBatchRequest,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import {
  sectionBatchActionMessages,
  sectionBatchItemMeta,
  sectionBatchKey,
  sectionBatchPreviewKey,
  sectionBatchStartMessages,
  sectionBatchStatusLabel,
} from "../../../../queries/sectionBatch";
import {
  modelFailureMessage,
  textModelSettingsKey,
} from "../../../../queries/textModel";
import { useNavigation } from "../../../../stores/navigation";
import { sectionBlockerMessages } from "./blockers";

type BatchAction =
  | { kind: "pause" | "resume" | "cancel"; batchId: string }
  | { kind: "retry"; batchId: string; chapterId: string };

const retryable = new Set(["failed", "blocked", "cancelled", "interrupted"]);

function runAction(projectId: string, action: BatchAction) {
  if (action.kind === "retry")
    return window.projects.retrySectionBatchItem(
      projectId,
      action.batchId,
      action.chapterId,
    );
  return action.kind === "pause"
    ? window.projects.pauseSectionBatch(projectId, action.batchId)
    : action.kind === "resume"
      ? window.projects.resumeSectionBatch(projectId, action.batchId)
      : window.projects.cancelSectionBatch(projectId, action.batchId);
}

export function SectionBatchPanel({
  projectId,
  enabled,
}: {
  projectId: string;
  enabled: boolean;
}) {
  const client = useQueryClient();
  const region = useId();
  const navigate = useNavigation((state) => state.navigate);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [concurrency, setConcurrency] = useState(2);
  const [confirmation, setConfirmation] =
    useState<StartSectionBatchRequest | null>(null);
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
    enabled: open,
    refetchOnMount: "always",
  });
  const preview = useQuery({
    queryKey: sectionBatchPreviewKey(projectId),
    queryFn: () => window.projects.readSectionBatchPreview(projectId),
    enabled: open && enabled,
    refetchOnMount: "always",
  });
  const batch = useQuery({
    queryKey: sectionBatchKey(projectId),
    queryFn: () => window.projects.readSectionBatch(projectId),
    enabled: open && enabled,
    refetchOnMount: "always",
    refetchInterval: (query) => {
      // 暂停时在途请求仍会结束，状态要继续刷新。
      const status = query.state.data?.status;
      return status === "running" || status === "paused" ? 500 : false;
    },
  });
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: sectionBatchKey(projectId) }),
      client.invalidateQueries({ queryKey: sectionBatchPreviewKey(projectId) }),
    ]);
  const start = useMutation({
    mutationFn: (request: StartSectionBatchRequest) =>
      window.projects.startSectionBatch(projectId, request),
    onSuccess(result) {
      if (result.status === "started") setSelected([]);
    },
    onSettled: refresh,
  });
  const act = useMutation({
    mutationFn: (action: BatchAction) => runAction(projectId, action),
    onSettled: refresh,
  });

  // 每节状态变化时刷新单节面板、任务和清单，候选仍由人工在小节内采用。
  const signature =
    batch.data?.items
      .map(({ chapterId, status }) => chapterId + ":" + status)
      .join("|") ?? "";
  useEffect(() => {
    if (!signature) return;
    void Promise.all([
      client.invalidateQueries({
        queryKey: ["section-model-run", projectId],
      }),
      client.invalidateQueries({ queryKey: sectionBatchPreviewKey(projectId) }),
      client.invalidateQueries({ queryKey: ["workbench", projectId] }),
      client.invalidateQueries({ queryKey: ["tasks"] }),
    ]);
  }, [client, projectId, signature]);

  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const state = batch.data;
  const active = state?.status === "running" || state?.status === "paused";
  const candidates = preview.data ?? [];
  const ready = candidates.filter(
    (candidate) => candidate.status === "ready" && !candidate.running,
  );
  const chosen = ready.filter((candidate) =>
    selected.includes(candidate.chapterId),
  );
  const busy =
    preview.isFetching || batch.isFetching || start.isPending || act.isPending;
  const problem =
    start.data && start.data.status !== "started"
      ? sectionBatchStartMessages[start.data.status]
      : act.data && act.data.status !== "ok"
        ? sectionBatchActionMessages[act.data.status]
        : start.isError || act.isError
          ? "批量操作未完成，请刷新后重试。"
          : undefined;

  function openConfirmation() {
    if (!config || !chosen.length) return;
    setConfirmation({
      batchId: crypto.randomUUID(),
      settingsRevision: config.revision,
      concurrency,
      items: chosen.map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      })),
    });
  }

  return (
    <Section
      title="批量写作"
      description="按已核对的材料排队生成各小节候选，候选仍需逐节人工采用。"
      actions={
        <Button
          size="sm"
          icon={Layers}
          aria-expanded={open}
          aria-controls={region}
          onClick={() => setOpen(!open)}
        >
          {open ? "收起批量" : "打开批量"}
        </Button>
      }
    >
      <div id={region} hidden={!open}>
        {open &&
          (preview.isError || batch.isError ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-sm text-stale-fg">
                暂时无法读取批量清单。
              </p>
              <Button
                size="sm"
                onClick={() =>
                  void Promise.all([preview.refetch(), batch.refetch()])
                }
              >
                重试读取
              </Button>
            </div>
          ) : preview.isPending || batch.isPending ? (
            <p role="status" className="text-sm text-fg-muted">
              正在核对可发送的小节…
            </p>
          ) : (
            <div className="space-y-4">
              {problem && (
                <p role="alert" className="text-sm text-failed-fg">
                  {problem}
                </p>
              )}
              {state && (
                <BatchProgress
                  state={state}
                  busy={busy}
                  onAction={(action) => act.mutate(action)}
                  onOpen={(chapterId) =>
                    navigate({
                      name: "workbench",
                      projectId,
                      step: "writing",
                      chapterId,
                    })
                  }
                />
              )}
              {!active && (
                <CandidateList
                  candidates={candidates}
                  selected={selected}
                  concurrency={concurrency}
                  canStart={!!config && chosen.length > 0 && !busy}
                  hasConfig={!!config}
                  onToggle={(chapterId) =>
                    setSelected((current) =>
                      current.includes(chapterId)
                        ? current.filter((id) => id !== chapterId)
                        : [...current, chapterId],
                    )
                  }
                  onSelectAll={() =>
                    setSelected(ready.map(({ chapterId }) => chapterId))
                  }
                  onClear={() => setSelected([])}
                  onConcurrency={setConcurrency}
                  onStart={openConfirmation}
                />
              )}
            </div>
          ))}
      </div>
      {!open && (
        <p className="text-xs text-fg-muted">
          一次批准多节材料，按并发排队生成；可暂停、继续、取消和单节重试。
        </p>
      )}
      <Dialog
        open={confirmation !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmation(null);
        }}
        title="发送所选小节材料并批量生成候选"
        description="每节按清单中已核对的材料发送到已配置的模型服务，生成结果仍需人工采用。"
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !confirmation ||
                !config ||
                confirmation.settingsRevision !== config.revision ||
                start.isPending
              }
              onClick={() => {
                if (!confirmation) return;
                start.mutate(confirmation);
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
                {config?.model.baseUrl}
              </dd>
            </div>
            <div>
              <dt className="font-medium">模型</dt>
              <dd className="break-all text-fg-muted">{config?.model.model}</dd>
            </div>
            <div>
              <dt className="font-medium">小节数量</dt>
              <dd className="text-fg-muted">{confirmation.items.length} 节</dd>
            </div>
            <div>
              <dt className="font-medium">并发</dt>
              <dd className="text-fg-muted">
                同时最多 {confirmation.concurrency} 节
              </dd>
            </div>
            <div>
              <dt className="font-medium">发送顺序</dt>
              <dd className="text-fg-muted">
                {chosen
                  .map(({ number, title }) => `${number} ${title}`.trim())
                  .join("、")}
              </dd>
            </div>
          </dl>
        )}
      </Dialog>
    </Section>
  );
}

function BatchProgress({
  state,
  busy,
  onAction,
  onOpen,
}: {
  state: SectionBatchState;
  busy: boolean;
  onAction: (action: BatchAction) => void;
  onOpen: (chapterId: string) => void;
}) {
  const finished = state.items.filter(
    ({ status }) => status !== "queued" && status !== "running",
  ).length;
  return (
    <div className="space-y-2 rounded-lg border border-line bg-subtle p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={state.status === "running" ? "running" : "neutral"}>
          {sectionBatchStatusLabel[state.status]}
        </Badge>
        <p className="text-sm text-fg-muted">
          已处理 {finished}/{state.items.length} 节 · 模型 {state.model} · 并发{" "}
          {state.concurrency}
        </p>
        <div className="ml-auto flex flex-wrap gap-2">
          {state.status === "running" && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onAction({ kind: "pause", batchId: state.id })}
            >
              暂停
            </Button>
          )}
          {(state.status === "paused" || state.status === "interrupted") && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onAction({ kind: "resume", batchId: state.id })}
            >
              继续
            </Button>
          )}
          {(state.status === "running" ||
            state.status === "paused" ||
            state.status === "interrupted") && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => onAction({ kind: "cancel", batchId: state.id })}
            >
              取消批量
            </Button>
          )}
        </div>
      </div>
      {state.status === "interrupted" && (
        <p className="text-sm text-stale-fg">
          上次批量未完成，已停止发送。确认后可继续排队的小节。
        </p>
      )}
      <ul
        aria-label="批量小节状态"
        className="divide-y divide-line rounded-md border border-line bg-surface"
      >
        {state.items.map((item) => (
          <BatchItemRow
            key={item.chapterId}
            item={item}
            busy={busy}
            onRetry={() =>
              onAction({
                kind: "retry",
                batchId: state.id,
                chapterId: item.chapterId,
              })
            }
            onOpen={() => onOpen(item.chapterId)}
          />
        ))}
      </ul>
    </div>
  );
}

function BatchItemRow({
  item,
  busy,
  onRetry,
  onOpen,
}: {
  item: SectionBatchItem;
  busy: boolean;
  onRetry: () => void;
  onOpen: () => void;
}) {
  const meta = sectionBatchItemMeta[item.status];
  return (
    <li className="space-y-1 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-words text-sm text-fg">
          {`${item.number} ${item.title}`.trim()}
        </span>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {item.attempts > 1 && (
          <span className="text-xs text-fg-muted">第 {item.attempts} 次</span>
        )}
        <div className="ml-auto flex shrink-0 gap-2">
          {retryable.has(item.status) && (
            <Button size="sm" disabled={busy} onClick={onRetry}>
              重试
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onOpen}>
            查看小节
          </Button>
        </div>
      </div>
      {item.reason && (
        <p className="text-xs text-fg-muted">
          {sectionBlockerMessages[item.reason]}
        </p>
      )}
      {item.failure && (
        <p className="text-xs text-failed-fg">
          {modelFailureMessage(item.failure)}
        </p>
      )}
    </li>
  );
}

function CandidateList({
  candidates,
  selected,
  concurrency,
  canStart,
  hasConfig,
  onToggle,
  onSelectAll,
  onClear,
  onConcurrency,
  onStart,
}: {
  candidates: SectionBatchCandidate[];
  selected: string[];
  concurrency: number;
  canStart: boolean;
  hasConfig: boolean;
  onToggle: (chapterId: string) => void;
  onSelectAll: () => void;
  onClear: () => void;
  onConcurrency: (value: number) => void;
  onStart: () => void;
}) {
  if (!candidates.length)
    return (
      <p className="text-sm text-fg-muted">
        确认目录并保存各小节写作计划后，才可批量生成。
      </p>
    );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onSelectAll}>
          全选可发送
        </Button>
        <Button size="sm" onClick={onClear} disabled={!selected.length}>
          清空选择
        </Button>
        <label className="ml-auto flex items-center gap-2 text-sm">
          并发
          <select
            className="rounded-md border border-line-strong bg-surface px-2 py-1 text-fg"
            value={concurrency}
            onChange={(event) =>
              onConcurrency(Number(event.currentTarget.value))
            }
          >
            {[1, 2, 3, 4].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <Button variant="primary" disabled={!canStart} onClick={onStart}>
          批量生成
        </Button>
      </div>
      {!hasConfig && (
        <p className="text-sm text-fg-muted">请先在设置中保存文本模型。</p>
      )}
      <ul
        aria-label="可批量生成的小节"
        className="divide-y divide-line rounded-md border border-line"
      >
        {candidates.map((candidate) => {
          const sendable = candidate.status === "ready" && !candidate.running;
          return (
            <li key={candidate.chapterId} className="space-y-1 px-3 py-2">
              <label className="flex flex-wrap items-center gap-2">
                <input
                  type="checkbox"
                  disabled={!sendable}
                  checked={sendable && selected.includes(candidate.chapterId)}
                  onChange={() => onToggle(candidate.chapterId)}
                />
                <span className="min-w-0 break-words text-sm text-fg">
                  {`${candidate.number} ${candidate.title}`.trim()}
                </span>
                {candidate.hasCandidate && <Badge tone="done">已有候选</Badge>}
                {candidate.running && <Badge tone="running">生成中</Badge>}
                {candidate.materialBytes !== undefined && (
                  <span className="text-xs text-fg-muted">
                    材料 {candidate.materialBytes} 字节
                  </span>
                )}
              </label>
              {candidate.status === "blocked" && candidate.reason && (
                <p className="text-xs text-fg-muted">
                  {sectionBlockerMessages[candidate.reason]}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
