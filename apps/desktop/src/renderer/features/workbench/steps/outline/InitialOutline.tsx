import { useState } from "react";
import { budgetOutline } from "./word-budget";
import { SectionPreview } from "./SectionPreview";
import {
  initialOutlineRequest,
  type OutlineWorkspace,
  type OutlineDraftChapter,
  type OutlineSelectionReview,
  type OutlineAdjustment,
} from "@chengtou/contracts";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { Button } from "../../../../components/Button";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { cacheDraft, outlineDraftKey } from "./outline-draft-editor";

export function InitialOutline({
  projectId,
  revision,
  scopeVersion,
  confirmedAt,
  work,
  review,
  active,
  disabled,
  onPreview,
}: {
  work: OutlineWorkspace;
  review?: OutlineSelectionReview | null;
  active?: OutlineDraftChapter;
  disabled: boolean;
  onPreview: (value: boolean) => void;
  projectId: string;
  revision: string;
  scopeVersion: number;
  confirmedAt: string;
}) {
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
  });
  const config = settings.data?.status === "ready" ? settings.data : undefined;
  const [instruction, setInstruction] = useState("");
  const [restore, setRestore] = useState(false);
  const proposal = useMutation({
    mutationKey: ["generateOutline", projectId],
    onError: () => onPreview(false),
    mutationFn: async (adjustment: OutlineAdjustment) => {
      if (!config) throw new Error("请先配置文本模型。");
      return window.projects.suggestInitialOutline(
        projectId,
        revision,
        config.revision,
        adjustment,
      );
    },
  });
  const [requested, setRequested] = useState<number>();
  const target = proposal.variables?.rootId;
  const repair = proposal.variables?.repair;
  const local = !!target || repair;
  const budget = proposal.data && budgetOutline(proposal.data, requested);
  const plan =
    budget && local
      ? { ...budget, proposal: proposal.data!, valid: true, leaves: 0 }
      : budget;
  const stale = !!plan && proposal.variables?.key !== work.key;
  function close() {
    proposal.reset();
    setRestore(false);
    onPreview(false);
  }
  const save = useMutation({
    mutationFn: async (confirmOnSave: boolean) => {
      if (!restore && (!plan?.valid || stale))
        throw new Error("目录已变化，请重新生成。");
      const request = initialOutlineRequest(
        plan?.proposal ?? { chapters: [], excluded: [] },
        scopeVersion,
        confirmedAt,
        revision,
      );
      if (local && plan) {
        request.chapters = work.chapters.map((c) =>
          target === c.id ? plan.proposal.chapters[0].chapter : c,
        );
        request.initialMappings = repair
          ? [
              ...(request.initialMappings ?? []),
              ...(review?.coverage.flatMap((e) =>
                e.status === "mapped" && e.decision?.kind === "chapter"
                  ? [{ scoreId: e.scoreId, chapterId: e.decision.chapterId }]
                  : [],
              ) ?? []),
            ]
          : undefined;
      }
      const result = await window.projects.saveOutlineDraft(projectId, {
        ...request,
        expectedVersion: work.version,
        replaceKey: work.key,
        restoreBackup: restore,
        confirmOnSave,
      });
      if (result.status !== "saved")
        throw new Error("目录已变化，请刷新后核对。");
      cacheDraft(
        outlineDraftKey(projectId, scopeVersion, revision),
        result.draft,
      );
    },
    onSuccess: () => {
      close();
      setInstruction("");
    },
  });
  function generate(options: Partial<OutlineAdjustment> = {}) {
    save.reset();
    setRequested(undefined);
    onPreview(true);
    proposal.mutate({
      key: work.key,
      instruction: instruction.trim(),
      ...options,
    });
  }
  const error = proposal.error ?? save.error;
  return (
    <div className="space-y-2 rounded-lg border border-line bg-subtle p-3">
      {config && !restore ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={work.chapters.length ? "secondary" : "primary"}
              icon={Sparkles}
              disabled={disabled || proposal.isPending || save.isPending}
              onClick={() => generate()}
            >
              {proposal.isPending
                ? "正在生成建议…"
                : work.chapters.length
                  ? "AI 重新编制"
                  : "发送并生成完整目录"}
            </Button>
            {active?.contentMode === "ai" && (
              <Button
                disabled={disabled || proposal.isPending || save.isPending}
                onClick={() => generate({ rootId: active.id })}
              >
                AI 细化本章
              </Button>
            )}
            {!!review?.blockingScoreIds.length && work.chapters.length > 0 && (
              <Button
                disabled={disabled || proposal.isPending || save.isPending}
                onClick={() => generate({ repair: true })}
              >
                AI 补齐评分关联
              </Button>
            )}
          </div>
          <input
            aria-label="目录调整要求"
            className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm"
            maxLength={500}
            value={instruction}
            disabled={proposal.isPending || save.isPending}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="可选，例：细化高分项，把整份目录控制在 30 节以内"
          />
          <p className="text-xs text-fg-muted">
            点击生成会将相关目录标题、评分名称、分值、标准和调整要求发送至{" "}
            {config.model.model}（{config.model.baseUrl}
            ）。先预览，采纳后才改动草稿。
          </p>
        </>
      ) : (
        !config && (
          <p className="text-sm">
            可手工编制，或在设置中配置文本模型后由 AI 起草。
          </p>
        )
      )}
      {work.backup && !plan && !proposal.isPending && (
        <div className="space-y-2">
          {restore ? (
            <>
              <p>将替换当前草稿及评分关系，恢复后可再次切换。</p>
              <p>{work.backup.titles.join(" · ") || "空目录"}</p>
              <Button
                disabled={disabled || save.isPending}
                onClick={() => save.mutate(false)}
              >
                恢复目录和评分
              </Button>
              <Button disabled={save.isPending} onClick={close}>
                取消
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => {
                save.reset();
                setRestore(true);
                onPreview(true);
              }}
            >
              切换到上一版目录
            </Button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-failed-fg">
          {error.message}
        </p>
      )}
      {plan && (
        <>
          {stale && <p role="alert">目录已变化，请放弃建议后重新生成。</p>}
          {work.chapters.length > 0 && (
            <div className="rounded border border-line p-2 text-sm">
              <p className="font-semibold">
                {repair
                  ? "仅补齐下列评分，保留已有安排"
                  : target
                    ? "仅替换本章小节"
                    : "将替换整份草稿和评分关联"}{" "}
                · 采纳后可恢复上一版
              </p>
              {!repair && (
                <details>
                  <summary className="cursor-pointer">
                    对照当前目录 · 调整后请复核已有正文
                  </summary>
                  {work.chapters
                    .filter((c) => !target || c.id === target)
                    .map((c, i) => (
                      <div key={c.id}>
                        {c.title}
                        <SectionPreview
                          nodes={c.sections ?? []}
                          number={String(i + 1)}
                          scores={[]}
                        />
                      </div>
                    ))}
                </details>
              )}
              {!local &&
                work.chapters
                  .filter(
                    (c) =>
                      !plan.proposal.chapters.some(
                        (n) => n.chapter.id === c.id,
                      ),
                  )
                  .map((c) => (
                    <p key={c.id} className="text-stale-fg">
                      移出 · {c.title}
                    </p>
                  ))}
            </div>
          )}
          {plan.leaves > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label>
                AI 写作总字数{" "}
                <input
                  className="w-28 rounded-md border border-line-strong bg-surface px-2 py-1"
                  type="number"
                  min={plan.min}
                  max={plan.max}
                  value={plan.total || ""}
                  disabled={save.isPending}
                  onChange={(e) => setRequested(Number(e.target.value))}
                />
              </label>
              <span className="text-fg-muted">
                {plan.leaves} 个写作小节 · 按分值和小节数分配
              </span>
              {!plan.valid && (
                <span role="alert" className="text-failed-fg">
                  请输入 {plan.min} 至 {plan.max} 的整数字数
                </span>
              )}
            </div>
          )}
          <ol className="space-y-2">
            {plan.proposal.chapters.map(
              ({ chapter, added, reason, scores }, i) => (
                <li key={chapter.id} className="rounded-md bg-surface p-2">
                  <p className="font-medium">
                    {i + 1}. {chapter.title} · {added ? "新增" : "原文"}{" "}
                    {plan.valid &&
                      chapter.targetWords &&
                      " · " + chapter.targetWords + " 字"}
                  </p>
                  <p className="text-sm">{reason}</p>
                  <p className="text-sm text-fg-muted">
                    {scores
                      .map((s) => s.name + " " + s.points + " 分")
                      .join(" / ") || "格式章节，无评分"}
                  </p>
                  {chapter.note && (
                    <p className="mt-1 text-sm">{chapter.note}</p>
                  )}
                  {!repair && chapter.sections && (
                    <SectionPreview
                      nodes={chapter.sections}
                      scores={scores}
                      number={String(i + 1)}
                    />
                  )}
                </li>
              ),
            )}
          </ol>
          {plan.proposal.excluded.length > 0 && (
            <p className="text-sm">
              未选入 · {plan.proposal.excluded.join(" / ")}
            </p>
          )}
          {!local && work.version === 0 && (
            <Button
              variant="primary"
              disabled={disabled || stale || save.isPending || !plan.valid}
              onClick={() => save.mutate(true)}
            >
              采纳并确认目录
            </Button>
          )}
          <Button
            variant={local || work.version > 0 ? "primary" : "secondary"}
            disabled={disabled || stale || save.isPending || !plan.valid}
            onClick={() => save.mutate(false)}
          >
            {target ? "采纳本章调整" : repair ? "采纳评分关联" : "采纳为草稿"}
          </Button>
          <Button
            variant="ghost"
            disabled={save.isPending}
            onClick={() => {
              save.reset();
              close();
            }}
          >
            放弃建议
          </Button>
        </>
      )}
    </div>
  );
}
