import type {
  SaveSectionPlanRequest,
  SectionPlanInput,
  SectionWritingPlanState,
} from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Dialog } from "../../../../components/Dialog";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { offlineRehearsalKey } from "../../../../queries/offlineRehearsal";
import { sectionModelMaterialKey } from "../../../../queries/sectionModelMaterial";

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
  const [session, setSession] = useState<Session>();
  const queryKey = [
    "sectionDraft",
    projectId,
    chapterId,
    "plan",
    outlineConfirmationId,
  ] as const;
  const query = useQuery({
    queryKey,
    queryFn: () => window.projects.readSectionPlan(projectId, chapterId),
    refetchOnMount: "always",
  });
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
              {blockers[review.status]}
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
                <div className="flex gap-1">
                  <dt>配图</dt>
                  <dd>{plan.wantsImage ? "计划使用" : "未计划"}</dd>
                </div>
              </dl>
            </div>
          )}
        </div>
      )}
      {session && (
        <PlanEditor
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
              client.invalidateQueries({ queryKey }),
              client.invalidateQueries({
                queryKey: offlineRehearsalKey(projectId, chapterId),
              }),
              client.invalidateQueries({
                queryKey: sectionModelMaterialKey(projectId, chapterId),
              }),
            ])
          }
          refreshProjects={() =>
            client.invalidateQueries({ queryKey: ["projects"] })
          }
          close={() => setSession(undefined)}
        />
      )}
    </Section>
  );
}

function PlanEditor({
  session,
  pending,
  outdated,
  save,
  refresh,
  refreshProjects,
  close,
}: {
  session: Session;
  pending: boolean;
  outdated: boolean;
  save: (request: SaveSectionPlanRequest) => Promise<unknown>;
  refresh: () => Promise<unknown>;
  refreshProjects: () => Promise<unknown>;
  close: () => void;
}) {
  const { initial, suggestion, basisKey, expectedPlanId } = session;
  const [fields, setFields] = useState(initial);
  const [words, setWords] = useState(String(initial.targetWords));
  const [discard, setDiscard] = useState(false);
  const mutation = useMutation({
    mutationFn: save,
    onSuccess: async () => {
      await Promise.all([refresh(), refreshProjects()]);
      close();
    },
    onError: () => {
      void refresh();
    },
  });
  const dirty =
    fields.focus !== initial.focus ||
    fields.wantsTable !== initial.wantsTable ||
    fields.wantsImage !== initial.wantsImage ||
    words !== String(initial.targetWords);
  const focus = fields.focus.trim();
  const targetWords = /^[0-9]+$/.test(words) ? Number(words) : NaN;
  const validWords =
    Number.isSafeInteger(targetWords) &&
    targetWords >= 100 &&
    targetWords <= 10_000;
  const validFocus = focus.length > 0 && focus.length <= 2_000;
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
                !validWords ||
                !validFocus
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
                  edit({ wantsImage: event.currentTarget.checked })
                }
              />
              计划使用配图
            </label>
          </fieldset>
        </div>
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
