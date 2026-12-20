import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  compareScores,
  reassessFinal,
  type ReviewRound,
} from "./reassess-final";
import { SchemeConfirmations } from "./SchemeConfirmations";
import type {
  FinalChange,
  FinalPlan,
  TrialFinding,
  ReviewCriterion,
} from "@chengtou/contracts";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { Button } from "../../../../components/Button";

const status = {
  covered: "已响应",
  partial: "部分响应",
  missing: "缺少响应",
  unverified: "需核实",
};
function position(c: FinalChange) {
  return JSON.stringify([c.chapterId, c.line]);
}
export function FinalRepairPanel({
  projectId,
  reviewKey,
}: {
  projectId: string;
  reviewKey: string;
}) {
  const plan = useQuery({
    queryKey: ["workbench", projectId, "finalPlan", reviewKey],
    queryFn: () => window.projects.finalPlan(projectId),
  });
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
  });
  const model = settings.data?.status === "ready" ? settings.data : null;
  if (plan.isError) return <p role="alert">修复建议读取失败，请刷新预检。</p>;
  if (!plan.data || settings.isPending) return null;
  return (
    <ReviewSession
      key={plan.data.key + model?.revision}
      projectId={projectId}
      basis={plan.data}
      revision={model?.revision}
      modelName={model ? model.model.model + " · " + model.model.baseUrl : ""}
      fetching={settings.isFetching}
    />
  );
}

function ReviewSession({
  projectId,
  basis,
  revision,
  modelName,
  fetching,
}: {
  projectId: string;
  basis: FinalPlan;
  revision?: string;
  modelName: string;
  fetching: boolean;
}) {
  const client = useQueryClient();
  const roundKey = (key: string) => ["finalRound", projectId, key, revision];
  const [last] = useState(() =>
    client.getQueryData<ReviewRound>(roundKey(basis.key)),
  );
  const [results, setResults] = useState<TrialFinding[]>(last?.results ?? []);
  const [errors, setErrors] = useState<string[]>(last?.errors ?? []);
  const [running, setRunning] = useState(false);
  const [disabled, setDisabled] = useState<string[]>([]);
  const stop = useRef(false);
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );
  const comparison = compareScores(last?.previous ?? [], results);
  const [automatic, setAutomatic] = useState(true);
  function review(plan: FinalPlan, c: ReviewCriterion, previousGap?: string) {
    if (!revision) throw Error("模型配置不可用");
    return client.fetchQuery({
      queryKey: ["trialReview", projectId, c.id, c.inputKey, revision],
      staleTime: Infinity,
      retry: false,
      queryFn: () =>
        window.projects.trialReview(
          projectId,
          plan.key,
          c.id,
          revision,
          previousGap,
        ),
    });
  }
  const apply = useMutation({
    mutationFn: async (changes: FinalChange[]) => {
      return window.projects.applyFinalChanges(projectId, basis.key, changes);
    },
    onSuccess: async () => {
      if (automatic && results.length && revision) {
        try {
          const next = await window.projects.finalPlan(projectId);
          const round = await reassessFinal(basis, next, results, (c, gap) =>
            review(next, c, gap),
          );
          client.setQueryData(roundKey(next.key), round);
        } catch {
          setErrors(["正文已保存，未能重新读取评审依据，请刷新预检。"]);
        }
      }
      await Promise.all(
        [
          "workbench",
          "localDraftExport",
          "sectionDraft",
          "section-batch-preview",
          "projects",
        ].map((k) =>
          client.invalidateQueries({
            queryKey: k === "projects" ? [k] : [k, projectId],
          }),
        ),
      );
    },
  });
  async function run() {
    if (!revision || running) return;
    setRunning(true);
    stop.current = false;
    setResults([]);
    setErrors([]);
    setDisabled([]);
    for (const c of basis.criteria) {
      if (stop.current) break;
      try {
        const r = await review(
          basis,
          c,
          last?.previous.find((p) => p.id === c.id)?.gap,
        );
        setResults((old) => [...old, r]);
      } catch (e) {
        setErrors((old) => [
          ...old,
          c.name + " · " + (e instanceof Error ? e.message : "评审失败"),
        ]);
      }
    }
    setRunning(false);
  }
  if (
    !basis.criteria.length &&
    !basis.changes.length &&
    !basis.confirmations.length
  )
    return null;
  const changes = new Map<string, FinalChange>();
  for (const c of [...basis.changes, ...results.flatMap((r) => r.changes)])
    if (!changes.has(position(c))) changes.set(position(c), c);
  const selected = [...changes]
    .filter(([k]) => !disabled.includes(k))
    .map(([, c]) => c);
  const scored = results.filter((r) => r.score !== null);
  const sum = (rs: TrialFinding[]) =>
    Number(rs.reduce((n, r) => n + (r.score ?? 0), 0).toFixed(2));
  const max = basis.criteria
    .filter((c) => scored.some((r) => r.id === c.id))
    .reduce((n, c) => n + c.points, 0);
  return (
    <section className="space-y-3 rounded-md border border-line bg-surface p-4 text-sm">
      <h3 className="font-medium">终审修复与逐项模拟评审</h3>
      <p className="text-xs text-fg-muted">
        已确认的事实在本地匹配。
        {revision
          ? "评审会向 " +
            modelName +
            " 发送评分标准、相关已采用正文及匹配的证明材料名称，不发送图片，每项一次，引文不符时再试一次。"
          : "配置文本模型后可逐项评审。"}{" "}
        证书原件、技术偏离和签章仍需核实。
      </p>
      {!!basis.criteria.length && (
        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <Button
              onClick={() => {
                stop.current = true;
              }}
            >
              当前项后停止
            </Button>
          ) : (
            <Button
              disabled={!revision || apply.isPending || fetching}
              onClick={() => void run()}
            >
              逐项评审并起草修复建议（{basis.criteria.length} 项）
            </Button>
          )}
          <span>
            已评 {results.length} 项 · 失败 {errors.length} 项
          </span>
          {!!scored.length && (
            <span>
              可估分 {scored.length} 项 · 模拟小计 {sum(scored)} /{" "}
              {Number(max.toFixed(2))} 分
            </span>
          )}
        </div>
      )}
      {!!results.length && (
        <label className="block">
          <input
            type="checkbox"
            disabled={running || apply.isPending}
            checked={automatic}
            onChange={() => setAutomatic(!automatic)}
          />{" "}
          保存或批量确认后自动复评有变化的已评项（会向模型发送上轮意见）
        </label>
      )}
      {apply.isPending && <p role="status">正在保存并复检，请稍候…</p>}
      {last && !running && (
        <p role="status">
          已保存 · 复评成功{" "}
          {
            last.previous.filter((p) => results.some((r) => r.id === p.id))
              .length
          }{" "}
          项，沿用 {last.results.length - last.changed + last.errors.length}{" "}
          项原评审。
          {comparison.count > 0 && (
            <span className="block">
              本轮复评中可比较的 {comparison.count} 项合计 {comparison.before} →{" "}
              {comparison.after} 分。
            </span>
          )}
          {comparison.excluded > 0 && (
            <span className="block">
              {comparison.excluded} 项缺少可比结果，未按零分处理。
            </span>
          )}
        </p>
      )}
      <SchemeConfirmations
        items={basis.confirmations}
        busy={running || apply.isPending}
        submit={(items) => apply.mutate(items)}
      />
      {errors.map((t) => (
        <p key={t} role="alert">
          {t}
        </p>
      ))}
      {basis.criteria.map((c) => {
        const r = results.find((v) => v.id === c.id);
        const old = last?.previous.find((x) => x.id === c.id);
        if (!r)
          return c.evidence.length ? (
            <details key={c.id}>
              <summary>
                {c.name} · 关联材料 {c.evidence.length} 份
              </summary>
              {c.evidence.map((e, i) => (
                <p key={i}>{e}</p>
              ))}
            </details>
          ) : null;
        return (
          <details key={c.id}>
            <summary className="cursor-pointer">
              {c.name} · {status[r.status]} ·{" "}
              {r.score === null
                ? "暂不估分"
                : r.score + " / " + c.points + " 分"}
            </summary>
            <p className="text-fg-muted">
              {c.titles.join("、")} · {c.criterion}
            </p>
            {old && (
              <p>
                修复前 {old.score ?? "未估分"} → 复评 {r.score ?? "未估分"} ·
                原意见 {old.gap}
              </p>
            )}
            {c.evidence.map((e, i) => (
              <p key={i}>{e}</p>
            ))}
            {r.impact && <p className="font-medium">复评结论 {r.impact}</p>}
            {r.quote && <blockquote>正文依据「{r.quote}」</blockquote>}
            <p>{r.gap}</p>
            {r.impact &&
              r.score !== null &&
              old?.score !== null &&
              old &&
              r.score < old.score && (
                <p role="alert">本项模拟分下降，请对照原版本复核。</p>
              )}
          </details>
        );
      })}
      {!!changes.size && (
        <>
          <p>勾选后批量写入新正文版本，原版本保留。AI 补写带复核标记。</p>
          {[...changes].map(([k, c]) => (
            <label key={k} className="block border-t border-line pt-2">
              <input
                type="checkbox"
                disabled={running || apply.isPending}
                checked={!disabled.includes(k)}
                onChange={() =>
                  setDisabled((old) =>
                    old.includes(k) ? old.filter((x) => x !== k) : [...old, k],
                  )
                }
              />{" "}
              {c.title} · 第 {c.line + 1} 行 · {c.reason}
              <span className="block text-fg-muted">原文 {c.before}</span>
              <span className="block">改为 {c.after}</span>
            </label>
          ))}
          <Button
            variant="primary"
            disabled={running || apply.isPending || !selected.length}
            onClick={() => apply.mutate(selected)}
          >
            一键修复所选 {selected.length} 处并复检
          </Button>
        </>
      )}
      {apply.isError && <p role="alert">{apply.error.message}</p>}
    </section>
  );
}
