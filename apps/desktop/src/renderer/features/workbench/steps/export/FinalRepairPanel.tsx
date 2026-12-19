import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { FinalChange, TrialFinding } from "@chengtou/contracts";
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
  const client = useQueryClient();
  const plan = useQuery({
    queryKey: ["workbench", projectId, "finalPlan", reviewKey],
    queryFn: () => window.projects.finalPlan(projectId),
  });
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
  });
  const model = settings.data?.status === "ready" ? settings.data : null;
  const [results, setResults] = useState<TrialFinding[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [disabled, setDisabled] = useState<string[]>([]);
  const stop = useRef(false);
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );
  const basis = plan.data;
  const apply = useMutation({
    mutationFn: async (changes: FinalChange[]) => {
      if (!basis) throw Error("请重新预检");
      return window.projects.applyFinalChanges(projectId, basis.key, changes);
    },
    onSuccess: async () => {
      setResults([]);
      setDisabled([]);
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
    if (!basis || !model || running) return;
    setRunning(true);
    stop.current = false;
    setResults([]);
    setErrors([]);
    setDisabled([]);
    for (const c of basis.criteria) {
      if (stop.current) break;
      try {
        const r = await client.fetchQuery({
          queryKey: ["trialReview", projectId, basis.key, c.id, model.revision],
          staleTime: Infinity,
          retry: false,
          queryFn: () =>
            window.projects.trialReview(
              projectId,
              basis.key,
              c.id,
              model.revision,
            ),
        });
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
  if (plan.isError) return <p role="alert">修复建议读取失败，请刷新预检。</p>;
  if (!basis || (!basis.criteria.length && !basis.changes.length)) return null;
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
        {model
          ? "评审会向 " +
            model.model.model +
            " · " +
            model.model.baseUrl +
            " 发送评分标准和相关已采用正文，每项一次，引文不符时再试一次。"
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
              disabled={!model || apply.isPending || settings.isFetching}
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
      {errors.map((t) => (
        <p key={t} role="alert">
          {t}
        </p>
      ))}
      {basis.criteria.map((c) => {
        const r = results.find((v) => v.id === c.id);
        if (!r) return null;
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
            {r.quote && <blockquote>正文依据「{r.quote}」</blockquote>}
            <p>{r.gap}</p>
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
