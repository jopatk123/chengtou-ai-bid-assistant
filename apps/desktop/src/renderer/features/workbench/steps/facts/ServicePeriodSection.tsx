import { useState, useEffect, useRef } from "react";
import type { ServicePeriodFact } from "@chengtou/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpenCheck, CheckCircle2, TriangleAlert } from "lucide-react";
import { Badge } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { Notice } from "../../../../components/Notice";
import { Section } from "../../../../components/Panel";
import { formatDateTime } from "../../../../lib/format";
import { SourceRef } from "../../SourceRef";

function FactValue({ fact }: { fact: ServicePeriodFact }) {
  return (
    <div className="space-y-2">
      <p className="text-base font-semibold whitespace-pre-wrap break-words text-fg">
        {fact.value}
      </p>
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        <span>
          招标解析 V{fact.analysisResultVersion} · 投标范围 V{fact.scopeVersion}
        </span>
        <SourceRef target={fact.source} />
      </div>
    </div>
  );
}

export function ServicePeriodSection({ projectId }: { projectId: string }) {
  const [choice, setChoice] = useState("");
  const key = ["servicePeriod", projectId] as const;
  const client = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: () => window.projects.readServicePeriod(projectId),
    refetchOnMount: "always",
  });
  const save = useMutation({
    mutationFn: (reviewKey: string) =>
      window.projects.confirmServicePeriod(projectId, reviewKey),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: key }),
        client.invalidateQueries({ queryKey: ["sectionDraft", projectId] }),
        client.invalidateQueries({ queryKey: ["workbench", projectId] }),
        client.invalidateQueries({ queryKey: ["projects"] }),
      ]),
    onError: () => query.refetch(),
  });
  const state = query.isError ? undefined : query.data;
  const review = state?.review;
  const selectedKey =
    review?.status === "ready"
      ? review.reviewKey
      : review?.status === "ambiguous"
        ? review.candidates.find((candidate) => candidate.reviewKey === choice)
            ?.reviewKey
        : undefined;
  const current =
    state?.confirmation && !state.needsReview ? state.confirmation : null;

  const attempted = useRef("");
  const unique =
    review?.status === "ready"
      ? { key: review.reviewKey, value: review.fact.value }
      : review?.status === "ambiguous" &&
          review.candidates.length &&
          review.candidates.every(
            (c) => c.value.trim() === review.candidates[0].value.trim(),
          )
        ? {
            key: review.candidates[0].reviewKey,
            value: review.candidates[0].value,
          }
        : null;
  // 只在进入核对页并读取到最新依据后继承，期限变更仍由用户决定。
  useEffect(() => {
    if (
      !unique ||
      current ||
      query.isFetching ||
      !query.isFetchedAfterMount ||
      save.isPending ||
      attempted.current === unique.key
    )
      return;
    if (
      state?.confirmation &&
      state.confirmation.fact.value.trim() !== unique.value.trim()
    )
      return;
    attempted.current = unique.key;
    save.mutate(unique.key);
  }, [
    current,
    query.isFetching,
    query.isFetchedAfterMount,
    save,
    state,
    unique,
  ]);

  return (
    <>
      {state?.confirmation && state.needsReview && (
        <Notice
          tone="stale"
          icon={TriangleAlert}
          title="已确认的服务期限待复核"
        >
          <p className="mb-2">上游已变化，以下旧口径不用于当前写作。</p>
          <FactValue fact={state.confirmation.fact} />
        </Notice>
      )}
      <Section
        title="服务期限"
        description="自动继承已确认的交货和服务要求，期限变更或有冲突时请核对。"
        actions={
          current ? (
            <Badge tone="done">服务期限已确认</Badge>
          ) : review?.status === "ready" || review?.status === "ambiguous" ? (
            <Button
              icon={CheckCircle2}
              variant="primary"
              disabled={!selectedKey || query.isFetching || save.isPending}
              onClick={() => selectedKey && save.mutate(selectedKey)}
            >
              {save.isPending ? "正在确认…" : "确认服务期限"}
            </Button>
          ) : undefined
        }
      >
        {query.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2">
            无法读取项目事实。
            <Button size="sm" onClick={() => void query.refetch()}>
              重试读取
            </Button>
          </div>
        ) : current ? (
          <div className="space-y-2">
            <FactValue fact={current.fact} />
            {unique && review?.status === "ambiguous" && (
              <details>
                <summary>相同期限共 {review.candidates.length} 处</summary>
                {review.candidates.map((c) => (
                  <SourceRef key={c.reviewKey} target={c.source} />
                ))}
              </details>
            )}
            <p className="text-xs text-fg-muted">
              {formatDateTime(current.confirmedAt)} 确认
            </p>
          </div>
        ) : review?.status === "ready" ? (
          <FactValue fact={review.fact} />
        ) : review?.status === "outline_required" ? (
          <Notice tone="info" icon={BookOpenCheck} title="请先确认当前一级目录">
            目录和招标解析确认后，才能核对本次范围的服务期限。
          </Notice>
        ) : review?.status === "not_found" ? (
          <Notice
            tone="neutral"
            icon={TriangleAlert}
            title="当前解析未列明服务期限"
          >
            请回到「招标解析」核对原文与交货和服务要求。本工具不会补写期限。
          </Notice>
        ) : review?.status === "ambiguous" ? (
          <div className="space-y-3">
            <Notice tone="stale" icon={TriangleAlert} title="发现多处服务期限">
              请逐条核对原文，选择本次写作采用的期限，再点击「确认服务期限」。
            </Notice>
            <ul
              className="divide-y divide-line rounded-md border border-line"
              aria-label="服务期限候选"
            >
              {review.candidates.map((candidate, index) => (
                <li key={index} className="p-3">
                  <label className="mb-2 flex items-center gap-2">
                    <input
                      type="radio"
                      name="servicePeriod"
                      checked={choice === candidate.reviewKey}
                      disabled={save.isPending}
                      onChange={() => setChoice(candidate.reviewKey)}
                    />
                    采用第 {index + 1} 处服务期限
                  </label>
                  <FactValue fact={candidate} />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p role="status">正在读取服务期限…</p>
        )}
        {save.isError && (
          <p role="alert" className="mt-3 text-stale-fg">
            服务期限未确认。已重新读取，请核对当前目录和期限后重试。
          </p>
        )}
      </Section>
    </>
  );
}
