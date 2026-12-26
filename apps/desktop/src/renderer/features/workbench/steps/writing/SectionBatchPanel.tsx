import type {
  SectionBatchCandidate,
  SectionBatchState,
  StartSectionBatchRequest,
  TenderKind,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  adoptable,
  adoptEmptySections,
  prepareFullWriting,
} from "./full-writing";
import { Layers } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { BatchItemList } from "../../../shared/BatchItemList";
import {
  runSectionBatchAction,
  sectionBatchActionMessages,
  sectionBatchKey,
  sectionBatchPreviewKey,
  sectionBatchStartMessages,
  sectionBatchStatusLabel,
  type SectionBatchAction,
} from "../../../../queries/sectionBatch";
import { useWorkbench } from "../../../../queries/projects";
import { sectionBlockerMessage } from "../../../../queries/sectionBlockers";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { useNavigation } from "../../../../stores/navigation";

export function SectionBatchPanel({
  projectId,
  enabled,
  exportReview,
}: {
  projectId: string;
  enabled: boolean;
  exportReview?: boolean;
}) {
  const client = useQueryClient();
  const kind = useWorkbench(projectId).data?.tenderKind ?? "service";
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
    enabled,
    refetchOnMount: "always",
  });
  const preview = useQuery({
    queryKey: sectionBatchPreviewKey(projectId),
    queryFn: () => window.projects.readSectionBatchPreview(projectId),
    enabled,
    refetchOnMount: "always",
  });
  const batch = useQuery({
    queryKey: sectionBatchKey(projectId),
    queryFn: () => window.projects.readSectionBatch(projectId),
    enabled,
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
      if (result.status === "started") {
        setSelected([]);
        setNotice("");
      } else setOpen(true);
    },
    onSettled: refresh,
  });
  const act = useMutation({
    mutationFn: (action: SectionBatchAction) =>
      runSectionBatchAction(projectId, action),
    onSettled: refresh,
  });

  // 每节状态变化时刷新单节面板、任务和清单。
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
  const retry = ready.filter(
    (item) =>
      !item.hasCandidate &&
      !item.hasBody &&
      state?.items.some(
        (entry) =>
          entry.chapterId === item.chapterId && entry.status === "failed",
      ),
  );
  const sending =
    confirmation?.items
      .map((entry) =>
        candidates.find(
          (item) =>
            item.chapterId === entry.chapterId &&
            item.reviewKey === entry.reviewKey,
        ),
      )
      .filter((row): row is SectionBatchCandidate => !!row) ?? [];
  const chosen = ready.filter((candidate) =>
    selected.includes(candidate.chapterId),
  );
  const [adoption, setAdoption] = useState<SectionBatchCandidate[] | null>(
    null,
  );
  const [notice, setNotice] = useState("");
  const eligible = adoptable(candidates);
  const refreshWriting = () =>
    Promise.all(
      [
        "workbench",
        "sectionDraft",
        "section-batch-preview",
        "localDraftExport",
        "section-model-run",
      ]
        .map((prefix) =>
          client.invalidateQueries({ queryKey: [prefix, projectId] }),
        )
        .concat(client.invalidateQueries({ queryKey: ["projects"] })),
    );
  const prepare = useMutation({
    mutationFn: (only?: string) =>
      prepareFullWriting(window.projects, projectId, only),
    onSuccess: ({ ready, all, failed }) => {
      client.setQueryData(sectionBatchPreviewKey(projectId), all);
      const next = ready.slice(0, 200);
      setSelected(next.map((item) => item.chapterId));
      setNotice(
        [
          failed.length ? "未能保存计划：" + failed.join("、") : "",
          !next.length
            ? "没有可新生成的小节。已有正文、有效候选和生成中的小节会跳过，请展开批量清单核对。"
            : "",
          ready.length > 200
            ? "本次先生成前 200 节，完成后可继续生成其余小节。"
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
      if (next.length) openConfirmation(next);
      else setOpen(true);
    },
    onError: () => setNotice("准备全文失败，请重试。"),
    onSettled: refreshWriting,
  });
  const adopt = useMutation({
    mutationFn: (items: SectionBatchCandidate[]) =>
      adoptEmptySections(window.projects, projectId, items),
    onSuccess: ({ adopted, failed }) =>
      setNotice(
        "已采用 " +
          adopted +
          " 节。" +
          (failed.length ? "未能采用，请核对：" + failed.join("、") : ""),
      ),
    onSettled: refreshWriting,
  });
  const busy =
    prepare.isPending ||
    adopt.isPending ||
    preview.isFetching ||
    batch.isFetching ||
    start.isPending ||
    act.isPending;
  const problem =
    start.data && start.data.status !== "started"
      ? sectionBatchStartMessages[start.data.status]
      : act.data && act.data.status !== "ok"
        ? sectionBatchActionMessages[act.data.status]
        : start.isError || act.isError
          ? "批量操作未完成，请刷新后重试。"
          : undefined;

  function openConfirmation(items = chosen) {
    if (!config || !items.length) return;
    setConfirmation({
      batchId: crypto.randomUUID(),
      settingsRevision: config.revision,
      concurrency,
      items: items.map(({ chapterId, reviewKey }) => ({
        chapterId,
        reviewKey: reviewKey!,
      })),
    });
  }

  return (
    <Section
      title={exportReview ? "补齐空白小节" : "批量写作"}
      description="生成全文会按目录补齐计划并匹配项目知识，跳过已有正文和有效候选。"
      actions={
        <>
          {!active && (
            <Button
              variant="primary"
              size="sm"
              disabled={busy || !config || batch.isError}
              onClick={() => prepare.mutate(undefined)}
            >
              {prepare.isPending
                ? "准备中…"
                : exportReview
                  ? "AI 补写空白小节"
                  : "生成全文"}
            </Button>
          )}
          <Button
            size="sm"
            icon={Layers}
            aria-expanded={open}
            aria-controls={region}
            onClick={() => setOpen(!open)}
          >
            {open ? "收起批量" : "打开批量"}
          </Button>
        </>
      }
    >
      <div
        className="flex flex-wrap items-center gap-2 text-xs text-fg-muted"
        role="status"
      >
        {active && state && (
          <span>
            {sectionBatchStatusLabel[state.status]} · 已完成{" "}
            {state.items.filter((item) => item.status === "completed").length}/
            {state.items.length}
          </span>
        )}
        {!config && !settings.isPending && (
          <span>请先在设置中保存文本模型。</span>
        )}
        {!open && (preview.isError || batch.isError) && (
          <span>无法读取清单，请打开批量重试。</span>
        )}
        {eligible.length > 0 && (
          <Button
            size="sm"
            disabled={busy || active || preview.isError}
            onClick={() => setAdoption(eligible)}
          >
            批量采用 {eligible.length} 节
          </Button>
        )}
        {!active && retry.length > 0 && (
          <Button
            size="sm"
            disabled={!config || busy}
            onClick={() => openConfirmation(retry)}
          >
            重试失败的 {retry.length} 节
          </Button>
        )}
        {notice}
      </div>
      <Dialog
        open={!!adoption}
        onOpenChange={(next) => {
          if (!next) setAdoption(null);
        }}
        title="批量采用空白小节的候选"
        description="已筛除篇幅偏差超过 30%、含待填标记、缺少评分引用和响应表的候选。引用不代表满足评分要求，请核对正文。"
        footer={
          <>
            <Button onClick={() => setAdoption(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={!adoption || busy || active}
              onClick={() => {
                if (adoption) adopt.mutate(adoption);
                setAdoption(null);
              }}
            >
              确认采用 {adoption?.length} 节
            </Button>
          </>
        }
      >
        {adoption?.map((item) => (
          <p key={item.chapterId}>
            {item.number} {item.title}
          </p>
        ))}
      </Dialog>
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
                  tenderKind={kind}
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
                  tenderKind={kind}
                  selected={selected}
                  concurrency={concurrency}
                  canStart={
                    !!config &&
                    chosen.length > 0 &&
                    chosen.length <= 200 &&
                    !busy
                  }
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
                  onStart={() => openConfirmation()}
                />
              )}
            </div>
          ))}
      </div>
      <Dialog
        open={confirmation !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmation(null);
        }}
        title="发送所选小节材料并批量生成候选"
        description="每节将写作计划、事实、原文摘录及引用材料发送给模型。生成后可集中审核和采用。"
        footer={
          <>
            <Button onClick={() => setConfirmation(null)}>返回核对</Button>
            <Button
              variant="primary"
              disabled={
                !confirmation ||
                !config ||
                confirmation.settingsRevision !== config.revision ||
                sending.length !== confirmation.items.length ||
                start.isPending
              }
              onClick={() => {
                if (!confirmation) return;
                setOpen(true);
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
              <dd className="text-fg-muted">
                {confirmation.items.length} 节 · 计划{" "}
                {sending.reduce(
                  (sum, item) => sum + (item.targetWords ?? 0),
                  0,
                )}{" "}
                字 · 跳过 {candidates.length - confirmation.items.length} 节
              </dd>
              {sending.length !== confirmation.items.length && (
                <p role="alert">材料已变化，请返回重新选择。</p>
              )}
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
                {sending.map((item) => (
                  <p key={item.chapterId}>
                    {item.number} {item.title} · {item.targetWords} 字
                    {item.figureQuota
                      ? " · 配图最多 " + item.figureQuota + " 张"
                      : ""}
                    {item.knowledgeTitles?.length
                      ? " · 引用 " + item.knowledgeTitles.join("、")
                      : ""}
                  </p>
                ))}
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
  tenderKind,
  busy,
  onAction,
  onOpen,
}: {
  state: SectionBatchState;
  tenderKind: TenderKind;
  busy: boolean;
  onAction: (action: SectionBatchAction) => void;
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
      <BatchItemList
        items={state.items}
        tenderKind={tenderKind}
        busy={busy}
        onRetry={(item) =>
          onAction({
            kind: "retry",
            batchId: state.id,
            chapterId: item.chapterId,
          })
        }
        onOpen={(item) => onOpen(item.chapterId)}
      />
    </div>
  );
}

function CandidateList({
  candidates,
  tenderKind,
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
  tenderKind: TenderKind;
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
    return <p className="text-sm text-fg-muted">请先确认写作目录。</p>;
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
          {selected.length > 200 ? "每批最多 200 节" : "批量生成"}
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
                {candidate.hasBody && <Badge tone="done">已有正文</Badge>}
                {candidate.hasCandidate && <Badge tone="done">已有候选</Badge>}
                {candidate.running && <Badge tone="running">生成中</Badge>}
                {candidate.materialBytes !== undefined && (
                  <span className="text-xs text-fg-muted">
                    材料 {candidate.materialBytes} 字节
                  </span>
                )}
              </label>
              {candidate.reviewReasons.map((reason) => (
                <p key={reason} className="text-xs text-stale-fg">
                  {reason}
                </p>
              ))}
              {candidate.status === "blocked" && candidate.reason && (
                <p className="text-xs text-fg-muted">
                  {sectionBlockerMessage(candidate.reason, tenderKind)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
