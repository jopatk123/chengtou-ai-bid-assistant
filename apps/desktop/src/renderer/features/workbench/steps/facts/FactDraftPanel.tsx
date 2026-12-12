import type {
  AdoptFactDraftRequest,
  FactDraftLibraryReview,
  FactDraftCandidate,
  FactDraftCandidateGroup,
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
import { FACT_SOURCE_META } from "../../../shared/labels";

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

function keyOf(groupTitle: string, label: string): string {
  return `${groupTitle.trim()}\u0000${label.trim()}`;
}

/** 已进入事实表且有取值的候选无需再采用。 */
function filledKeys(
  groups: { id: string; title: string }[],
  items: {
    groupId: string;
    label: string;
    value: string | null;
  }[],
) {
  const titles = new Map(groups.map((group) => [group.id, group.title]));
  return new Set(
    items
      .filter((item) => item.value !== null)
      .map((item) => keyOf(titles.get(item.groupId) ?? "", item.label)),
  );
}

function CandidateRow({
  candidate,
  adopted,
  pending,
  onAdopt,
}: {
  candidate: FactDraftCandidate;
  adopted: boolean;
  pending: boolean;
  onAdopt: () => void;
}) {
  const source = FACT_SOURCE_META[candidate.sourceKind];
  return (
    <li className="space-y-1.5 border-t border-line p-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-fg">{candidate.label}</span>
        <Badge tone={source.tone}>{source.label}</Badge>
        {candidate.hardRequirement && <Badge tone="stale">硬性要求</Badge>}
        {candidate.blockedReason && <Badge tone="pending">不补全</Badge>}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          disabled={adopted || pending}
          onClick={onAdopt}
        >
          {adopted ? "已在事实表" : "采用"}
        </Button>
      </div>
      <p className="text-sm text-fg">
        {candidate.value ?? <span className="text-fg-subtle">缺值</span>}
      </p>
      <p className="text-xs text-fg-subtle">来源：{candidate.sourceNote}</p>
      {candidate.blockedReason && (
        <p className="text-xs text-stale-fg">{candidate.blockedReason}</p>
      )}
    </li>
  );
}

function CandidateGroups({
  groups,
  adopted,
  pending,
  onAdopt,
}: {
  groups: FactDraftCandidateGroup[];
  adopted: Set<string>;
  pending: boolean;
  onAdopt: (candidate: FactDraftCandidate) => void;
}) {
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <section
          key={group.title}
          aria-label={group.title}
          className="rounded-md border border-line"
        >
          <header className="border-b border-line bg-subtle px-3 py-2">
            <h4 className="text-sm font-semibold text-fg">{group.title}</h4>
          </header>
          <ul>
            {group.items.map((candidate) => (
              <CandidateRow
                key={keyOf(candidate.groupTitle, candidate.label)}
                candidate={candidate}
                adopted={adopted.has(
                  keyOf(candidate.groupTitle, candidate.label),
                )}
                pending={pending}
                onAdopt={() => onAdopt(candidate)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * 事实起草（FR-FCT-02、FR-FCT-04）：模型只产出候选，人工采用后才写入事实表；
 * 人员、资质、业绩、报价和招标硬性要求的承诺由程序拒绝补全。
 */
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
    mutationFn: (request: RunFactDraftRequest) =>
      window.projects.runFactDraft(projectId, request),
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
        client.invalidateQueries({ queryKey: sheetOptions.queryKey }),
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
  const adopted = sheet.data
    ? filledKeys(sheet.data.groups, sheet.data.items)
    : new Set<string>();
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

  function adoptItems(items?: { groupTitle: string; label: string }[]) {
    if (!draft || !sheet.data) return;
    adopt.mutate({
      runId: draft.runId,
      expectedVersion: sheet.data.version,
      items,
    });
  }

  return (
    <Section
      title="AI 起草"
      description="模型只产出候选，采用后才写入事实表；已有取值的人工内容不会被覆盖。"
      actions={
        <div className="flex items-center gap-2">
          {candidates.length > 0 && (
            <Badge tone="pending">{candidates.length} 条候选</Badge>
          )}
          <Button
            size="sm"
            variant="primary"
            icon={Sparkles}
            disabled={!ready || !config || settings.isFetching || !!runningId}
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
          <Button
            size="sm"
            disabled={
              !draft ||
              !sheet.data ||
              adopt.isPending ||
              candidates.length === 0
            }
            onClick={() => adoptItems()}
          >
            {adopt.isPending ? "正在采用…" : "全部采用"}
          </Button>
        </div>
      }
    >
      {query.isError ? (
        <p role="alert">无法读取起草状态，请重试。</p>
      ) : !state ? (
        <p role="status">正在读取起草状态…</p>
      ) : (
        <div className="space-y-3">
          {state.basisKey === null && (
            <p className="text-sm text-fg-muted">
              起草依据尚未就绪：需先完成一级目录确认，且招标解析结果不在待复核状态。
            </p>
          )}
          {state.findings === "none" && state.basisKey !== null && (
            <p className="text-sm text-fg-muted">
              尚未起草。发送前可核对资信库摘要和项目引用的知识片段。已有事实表内容不发送。
            </p>
          )}
          {state.findings === "stale" && (
            <p className="text-sm text-stale-fg">
              目录、解析结果、资料库材料或缺值方式已变化，之前的候选不再适用，请重新起草。
            </p>
          )}
          {draft && (
            <>
              <p className="text-sm text-fg-muted">
                {formatDateTime(draft.draftedAt)} 由 {draft.model} 完成起草。
              </p>
              <CandidateGroups
                groups={draft.groups}
                adopted={adopted}
                pending={adopt.isPending}
                onAdopt={(candidate) =>
                  adoptItems([
                    {
                      groupTitle: candidate.groupTitle,
                      label: candidate.label,
                    },
                  ])
                }
              />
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
            {runningId && <p role="status">正在起草事实候选…</p>}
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
                已采用：新增 {adoptResult.added} 条，补全缺值{" "}
                {adoptResult.filled} 条，跳过 {adoptResult.skipped} 条。
              </p>
            )}
            {adoptResult?.status === "conflict" && (
              <p role="alert" className="text-stale-fg">
                事实表已被更新，本次未采用任何候选。已按最新版本刷新，请核对后重新采用。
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
        description="将发送项目信息、交货和服务要求、评分要求、响应文件要求、项目概述、目录、缺值方式及下列资料。事实表内容、知识文档版号和原件位置留在本机。"
        wide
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
