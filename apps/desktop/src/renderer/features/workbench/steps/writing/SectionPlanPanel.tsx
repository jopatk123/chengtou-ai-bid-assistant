import {
  DEFAULT_FIGURE_METHODS,
  defaultFigureQuota,
  MAX_FIGURE_QUOTA,
  MAX_PLAN_KNOWLEDGE,
  PLAN_FIGURE_METHODS,
  type PlanFigureMethod,
  type SaveSectionPlanRequest,
  periodNoun,
  type SectionPlanInput,
  type SectionWritingPlanState,
  type TenderKind,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { isDemoMode } from "../../../../queries/dataSource";
import { useWorkbench } from "../../../../queries/projects";
import { sectionPlanOptions } from "../../../../queries/sectionPlan";
import { GENERATION_META } from "../../../shared/labels";

type Ready = Extract<SectionWritingPlanState["review"], { status: "ready" }>;
type Session = {
  basisKey: string;
  expectedPlanId: string | null;
  reviewing: boolean;
  initial: SectionPlanInput;
  suggestion: SectionPlanInput;
};
const blockers: Record<
  Exclude<SectionWritingPlanState["review"]["status"], "ready">,
  string
> = {
  outline_required: "请先确认一级目录。",
  outline_stale: "目录或评分映射已变化。请重新确认目录。",
  chapter_excluded: "此章不在当前确认的目录中。",
  fact_required: "请先确认服务期限。",
  fact_stale: "服务期限已待复核，请重新确认。",
  evidence_unavailable: "本章评分或出处不可用，请返回目录核对映射。",
};

function planBlocker(
  status: Exclude<SectionWritingPlanState["review"]["status"], "ready">,
  kind: TenderKind,
) {
  if (status === "fact_required") return `请先确认${periodNoun(kind)}。`;
  if (status === "fact_stale")
    return `${periodNoun(kind)}已待复核，请重新确认。`;
  return blockers[status];
}

export function SectionPlanPanel({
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
  const kind = useWorkbench(projectId).data?.tenderKind ?? "service";
  const [session, setSession] = useState<Session>();
  const options = sectionPlanOptions(
    projectId,
    chapterId,
    outlineConfirmationId,
  );
  const query = useQuery(options);
  const data = query.data;
  const saved = data?.saved;
  const pending = refreshingOutline || query.isFetching || query.isPending;
  const review = data?.review;
  const ready = review?.status === "ready" ? review : null;
  const usable = ready && !pending && !query.isError;
  const stale = data?.needsReview ?? false;
  const currentPlanId = saved?.id ?? null;
  const plan = saved?.plan ?? ready?.suggestion;

  function openEditor(revision: Ready) {
    setSession({
      basisKey: revision.basisKey,
      expectedPlanId: currentPlanId,
      reviewing: stale,
      initial: saved?.plan ?? revision.suggestion,
      suggestion: revision.suggestion,
    });
  }

  return (
    <Section
      title="本章写作计划"
      description="先定本章的写作重点和篇幅。表格、配图只记录意向，不会生成内容或修改正文。"
      actions={
        usable ? (
          <Button icon={Pencil} onClick={() => openEditor(ready)}>
            {stale
              ? "按新依据复核计划"
              : saved
                ? "编辑写作计划"
                : "拟定写作计划"}
          </Button>
        ) : undefined
      }
    >
      {pending ? (
        <p role="status" className="text-sm text-fg-muted">
          正在核对本章计划…
        </p>
      ) : query.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-stale-fg">
            暂时无法读取写作计划。
          </p>
          <Button size="sm" onClick={() => void query.refetch()}>
            重试读取计划
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {review && review.status !== "ready" && (
            <p role="status" className="text-sm text-fg-muted">
              {planBlocker(review.status, kind)}
            </p>
          )}
          {plan && (
            <div className="space-y-2 rounded-lg border border-line bg-subtle p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={stale ? "stale" : saved ? "done" : "neutral"}>
                  {stale
                    ? "旧计划待复核"
                    : saved
                      ? "写作计划已保存"
                      : "本地建议 · 未保存"}
                </Badge>
                {saved && (
                  <span className="text-xs text-fg-muted">
                    {formatDateTime(saved.savedAt)} 保存
                  </span>
                )}
              </div>
              <p className="selectable whitespace-pre-wrap break-words text-sm text-fg">
                {plan.focus}
              </p>
              <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
                <div className="flex gap-1">
                  <dt>目标字数</dt>
                  <dd className="font-medium tabular-nums text-fg">
                    {plan.targetWords.toLocaleString()} 字
                  </dd>
                </div>
                <div className="flex gap-1">
                  <dt>表格</dt>
                  <dd>{plan.wantsTable ? "计划使用" : "未计划"}</dd>
                </div>
                {plan.knowledgeIds.length > 0 && (
                  <div className="flex gap-1">
                    <dt>知识引用</dt>
                    <dd>{plan.knowledgeIds.length} 篇</dd>
                  </div>
                )}
                <div className="flex gap-1">
                  <dt>配图</dt>
                  <dd>
                    {plan.wantsImage
                      ? `最多 ${plan.figureQuota} 张 · ${plan.figureMethods
                          .map((method) => GENERATION_META[method].label)
                          .join("、")}`
                      : "未计划"}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      )}
      {session && (
        <PlanEditor
          projectId={projectId}
          session={session}
          pending={pending || query.isError}
          outdated={
            !pending &&
            !query.isError &&
            (!ready ||
              session.basisKey !== ready.basisKey ||
              session.expectedPlanId !== currentPlanId)
          }
          save={(request) =>
            window.projects.saveSectionPlan(projectId, chapterId, request)
          }
          refresh={() =>
            Promise.all([
              client.invalidateQueries({
                queryKey: ["sectionDraft", projectId, chapterId],
              }),
              client.invalidateQueries({
                queryKey: ["localDraftExport", projectId],
              }),
              client.invalidateQueries({
                queryKey: ["section-batch-preview", projectId],
              }),
              client.invalidateQueries({ queryKey: ["workbench", projectId] }),
              client.invalidateQueries({ queryKey: ["projects"] }),
            ])
          }
          close={() => setSession(undefined)}
        />
      )}
    </Section>
  );
}

function PlanEditor({
  projectId,
  session,
  pending,
  outdated,
  save,
  refresh,
  close,
}: {
  projectId: string;
  session: Session;
  pending: boolean;
  outdated: boolean;
  save: (request: SaveSectionPlanRequest) => Promise<unknown>;
  refresh: () => Promise<unknown>;
  close: () => void;
}) {
  const { initial, suggestion, basisKey, expectedPlanId } = session;
  const [fields, setFields] = useState(initial);
  const [words, setWords] = useState(String(initial.targetWords));
  const [discard, setDiscard] = useState(false);
  const mutation = useMutation({
    mutationFn: save,
    onSuccess: async () => {
      await refresh();
      close();
    },
    onError: () => {
      void refresh();
    },
  });
  const references = useQuery({
    queryKey: ["project-knowledge", projectId],
    queryFn: () => window.library.listProjectKnowledge(projectId),
    enabled: !isDemoMode,
  });
  const invalidKnowledge = fields.knowledgeIds.filter(
    (id) =>
      !references.data?.some((ref) => ref.documentId === id && !ref.stale),
  );
  const dirty =
    fields.focus !== initial.focus ||
    fields.knowledgeIds.join() !== initial.knowledgeIds.join() ||
    fields.wantsTable !== initial.wantsTable ||
    fields.wantsImage !== initial.wantsImage ||
    fields.figureQuota !== initial.figureQuota ||
    fields.figureMethods.join() !== initial.figureMethods.join() ||
    words !== String(initial.targetWords);
  const focus = fields.focus.trim();
  const targetWords = /^[0-9]+$/.test(words) ? Number(words) : NaN;
  const validWords =
    Number.isSafeInteger(targetWords) &&
    targetWords >= 100 &&
    targetWords <= 10_000;
  const validFocus = focus.length > 0 && focus.length <= 2_000;
  const validFigures = !fields.wantsImage || fields.figureMethods.length > 0;
  function askClose() {
    if (mutation.isPending) return;
    if (dirty) setDiscard(true);
    else close();
  }
  function edit(patch: Partial<SectionPlanInput>) {
    setFields((previous) => ({ ...previous, ...patch }));
    setDiscard(false);
    mutation.reset();
  }
  function toggleKnowledge(documentId: string, on: boolean) {
    if (on && fields.knowledgeIds.length >= MAX_PLAN_KNOWLEDGE) return;
    const next = on
      ? [...fields.knowledgeIds, documentId]
      : fields.knowledgeIds.filter((item) => item !== documentId);
    edit({ knowledgeIds: next });
  }
  function toggleMethod(method: PlanFigureMethod, on: boolean) {
    const next = on
      ? [...fields.figureMethods, method]
      : fields.figureMethods.filter((item) => item !== method);
    edit({
      figureMethods: PLAN_FIGURE_METHODS.filter((item) => next.includes(item)),
    });
  }
  const locked = mutation.isPending || discard;
  const input =
    "w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-fg";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) askClose();
      }}
      title="编辑本章写作计划"
      description={
        session.reviewing
          ? "当前显示上次保存的计划。请对照新依据和本地建议核对，保存后将按新依据记录一版。"
          : "核对重点、篇幅和图表意向后保存。不会改动已采用的正文。"
      }
      footer={
        discard ? (
          <>
            <Button onClick={() => setDiscard(false)}>继续编辑</Button>
            <Button onClick={close}>放弃计划修改</Button>
          </>
        ) : (
          <>
            <Button onClick={askClose} disabled={mutation.isPending}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={
                pending ||
                outdated ||
                mutation.isPending ||
                invalidKnowledge.length > 0 ||
                !validWords ||
                !validFocus ||
                !validFigures
              }
              onClick={() =>
                mutation.mutate({
                  basisKey,
                  expectedPlanId,
                  plan: { ...fields, focus, targetWords },
                })
              }
            >
              {mutation.isPending ? "正在保存…" : "保存写作计划"}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-3">
        <label className="block space-y-1 text-sm">
          <span>写作重点</span>
          <textarea
            rows={5}
            maxLength={2000}
            className={input + " resize-y"}
            value={fields.focus}
            readOnly={locked}
            aria-invalid={!validFocus}
            onChange={(event) => edit({ focus: event.currentTarget.value })}
          />
        </label>
        <div className="space-y-2">
          <h4 className="text-sm font-medium text-fg">引用知识</h4>
          {isDemoMode ? (
            <p className="text-xs text-fg-muted">
              演示数据不含资料库知识引用。
            </p>
          ) : references.isPending ? (
            <p role="status" className="text-xs text-fg-muted">
              正在读取项目已引用的知识文档…
            </p>
          ) : references.isError ? (
            <p role="alert" className="text-xs text-stale-fg">
              暂时无法读取知识引用。
              <Button size="sm" onClick={() => void references.refetch()}>
                重新读取
              </Button>
            </p>
          ) : references.data.length || invalidKnowledge.length ? (
            <fieldset
              disabled={locked}
              className="space-y-1.5 rounded-md border border-line bg-subtle p-3"
            >
              <legend className="px-1 text-xs text-fg-muted">
                写作时可引用 {fields.knowledgeIds.length} / {MAX_PLAN_KNOWLEDGE}{" "}
                篇
              </legend>
              {invalidKnowledge.length > 0 && (
                <div
                  className="flex flex-wrap items-center gap-2 text-sm text-stale-fg"
                  role="alert"
                >
                  有 {invalidKnowledge.length}{" "}
                  篇引用已移除或失效，请更新项目引用或清除后保存。
                  <Button
                    size="sm"
                    onClick={() =>
                      edit({
                        knowledgeIds: fields.knowledgeIds.filter(
                          (id) => !invalidKnowledge.includes(id),
                        ),
                      })
                    }
                  >
                    清除失效引用
                  </Button>
                </div>
              )}
              {references.data.map(
                ({
                  documentId,
                  title,
                  category,
                  stale,
                  missing,
                  documentVersion,
                }) => {
                  const checked = fields.knowledgeIds.includes(documentId);
                  return (
                    <label
                      key={documentId}
                      className="flex items-start gap-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={checked}
                        disabled={
                          (!checked && (stale || missing)) ||
                          (!checked &&
                            fields.knowledgeIds.length >= MAX_PLAN_KNOWLEDGE)
                        }
                        onChange={(event) =>
                          toggleKnowledge(
                            documentId,
                            event.currentTarget.checked,
                          )
                        }
                      />
                      <span className="min-w-0">
                        <span className="block break-words text-fg">
                          {title}
                        </span>
                        <span className="block text-xs text-fg-muted">
                          {category} · v{documentVersion}
                        </span>
                      </span>
                      {missing ? (
                        <Badge tone="stale">已删除</Badge>
                      ) : stale ? (
                        <Badge tone="stale">待复核</Badge>
                      ) : null}
                    </label>
                  );
                },
              )}
            </fieldset>
          ) : (
            <p className="text-xs text-fg-muted">
              项目还没有引用知识文档。可先在工作台「知识库」区引用，再选择本节要用的文档。
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="block max-w-40 space-y-1 text-sm">
            <span>目标字数</span>
            <input
              className={input}
              type="text"
              inputMode="numeric"
              value={words}
              readOnly={locked}
              aria-invalid={!validWords}
              aria-describedby="section-plan-word-limit"
              onChange={(event) => {
                setWords(event.currentTarget.value);
                edit({});
              }}
            />
            <span
              id="section-plan-word-limit"
              className="block text-xs text-fg-muted"
            >
              100 至 10,000 字
            </span>
          </label>
          <fieldset
            disabled={locked}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"
          >
            <legend className="sr-only">图表意向</legend>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={fields.wantsTable}
                onChange={(event) =>
                  edit({ wantsTable: event.currentTarget.checked })
                }
              />
              计划使用表格
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={fields.wantsImage}
                onChange={(event) =>
                  event.currentTarget.checked
                    ? edit({
                        wantsImage: true,
                        figureMethods: [...DEFAULT_FIGURE_METHODS],
                        figureQuota: Number.isSafeInteger(targetWords)
                          ? defaultFigureQuota(targetWords)
                          : 1,
                      })
                    : edit({
                        wantsImage: false,
                        figureMethods: [],
                        figureQuota: 0,
                      })
                }
              />
              计划使用配图
            </label>
          </fieldset>
        </div>
        {fields.wantsImage && (
          <div className="space-y-2 rounded-md border border-line bg-subtle p-3 text-sm">
            <fieldset
              disabled={locked}
              className="flex flex-wrap items-center gap-x-4 gap-y-2"
            >
              <legend className="mb-1 text-xs text-fg-muted">
                允许的生成方式（至少一种）
              </legend>
              {PLAN_FIGURE_METHODS.map((method) => (
                <label key={method} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={
                      method === "html_image" &&
                      !fields.figureMethods.includes(method)
                    }
                    checked={fields.figureMethods.includes(method)}
                    onChange={(event) =>
                      toggleMethod(method, event.currentTarget.checked)
                    }
                  />
                  {GENERATION_META[method].label}
                  {method === "html_image" && "（尚未支持自动生成）"}
                </label>
              ))}
            </fieldset>
            <label className="flex items-center gap-2">
              <span>本节最多</span>
              <select
                className="rounded-md border border-line-strong bg-surface px-2 py-1 text-fg"
                value={fields.figureQuota}
                disabled={locked}
                onChange={(event) =>
                  edit({ figureQuota: Number(event.currentTarget.value) })
                }
              >
                {Array.from(
                  { length: MAX_FIGURE_QUOTA },
                  (_, index) => index + 1,
                ).map((quota) => (
                  <option key={quota} value={quota}>
                    {quota} 张
                  </option>
                ))}
              </select>
            </label>
            {!validFigures && (
              <p role="alert" className="text-xs text-stale-fg">
                至少选择一种生成方式。
              </p>
            )}
          </div>
        )}
        <details className="text-xs text-fg-muted">
          <summary className="cursor-pointer">查看本地建议</summary>
          <p className="mt-1 whitespace-pre-wrap break-words">
            {suggestion.focus}
          </p>
          <p className="mt-1">
            建议 {suggestion.targetWords} 字。展开建议不会替换你的输入。
          </p>
        </details>
        {outdated ? (
          <p role="alert" className="text-sm text-stale-fg">
            依据或计划版本已变化，输入仍保留。请先复制要保留的文字，再退出并复核当前计划。
          </p>
        ) : mutation.isError ? (
          <p role="alert" className="text-sm text-stale-fg">
            未能保存，输入内容仍在。请核对后重试。
          </p>
        ) : null}
        {discard && (
          <p role="status" className="text-sm text-stale-fg">
            有未保存的修改，确定放弃吗？
          </p>
        )}
      </div>
    </Dialog>
  );
}
