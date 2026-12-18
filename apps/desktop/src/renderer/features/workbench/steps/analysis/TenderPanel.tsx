import { findingRows } from "./report-checks";
import type { useTenderState } from "./useTenderState";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  findingGroups,
  tenderTimeoutMs,
  type TechnicalAnalysisKey,
  type ReviewFinding,
} from "@chengtou/contracts";
import { Sparkles } from "lucide-react";
import { useNavigation } from "../../../../stores/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "../../../../components/Button";
import { textModelSettingsKey } from "../../../../queries/textModel";
import { queryClient } from "../../../../queries/projects";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import { SourceRef } from "../../SourceRef";

export function TenderPanel({
  data,
  state,
  scope,
  busy,
  editor,
  prepare,
  hasPending,
  version,
}: {
  data: WorkbenchSnapshot;
  state: ReturnType<typeof useTenderState>;
  scope: number;
  busy: boolean;
  hasPending: boolean;
  editor: (key: TechnicalAnalysisKey) => React.ReactNode;
  prepare: () => Promise<boolean>;
  version: (key: TechnicalAnalysisKey) => number;
}) {
  const id = data.project.id;
  const [filter, setFilter] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [open, setOpen] = useState(true);
  const settings = useQuery({
    queryKey: textModelSettingsKey,
    queryFn: () => window.settings.readTextModel(),
  });
  const config = settings.data?.status === "ready" ? settings.data : undefined;

  const report = state.data?.report;
  const mappings = useQuery({
    queryKey: ["tenderMapping", id, scope, data.savedAt],
    queryFn: () => window.projects.readOutlineScoreMappings(id),
    refetchOnMount: "always",
    enabled: !!report && !!data.technicalScores?.confirmedAt,
  });
  const action = useMutation({
    mutationKey: ["tender", id],
    mutationFn: async (work: () => Promise<void>) => work(),
    onSettled: async () => {
      await Promise.all([
        state.refetch(),
        queryClient.invalidateQueries({ queryKey: ["workbench", id] }),
        queryClient.invalidateQueries({ queryKey: ["projects"] }),
      ]);
    },
  });
  const running = state.data?.progress;
  const disabled = busy || action.isPending || !!running;
  const start = useNavigation((s) => s.analysisStart);
  const launch = useEffectEvent(() => {
    if (!start || useNavigation.getState().analysisStart !== start) return;
    useNavigation.setState({ analysisStart: undefined });
    if (start.scope === scope && !disabled) run(start.revision);
  });
  useEffect(() => {
    if (!start) return;
    const timer = window.setTimeout(() => launch(), 0);
    return () => window.clearTimeout(timer);
  }, [start]);
  function run(revision?: string) {
    if (revision === undefined) {
      void prepare();
      return;
    }
    setOpen(true);
    setFilter("");
    setShowAll(false);
    action.mutate(async () => {
      if (!(await prepare())) return;
      const request = window.projects.runTenderAgent(id, scope, revision);
      void state.refetch();
      await request;
    });
  }
  function review(index: number, status: ReviewFinding["status"]) {
    if (!report) return;
    const key = findingGroups[report.findings[index].group];
    action.mutate(() =>
      window.projects.reviewTenderFinding(id, {
        scope,
        reportId: report.id,
        index,
        status,
        resultVersion: key ? version(key) : undefined,
      }),
    );
  }
  const rows = findingRows(data, scope, report?.findings ?? []);
  const additions = rows.filter(({ f }) => f.automatic === "已补入");
  const activeRows = rows.filter((row) => showAll || row.kind !== "归档");
  const groups = Object.keys(findingGroups).filter(
    (group) =>
      group === filter || activeRows.some(({ f }) => f.group === group),
  );
  const categories = ["风险与疑点", "内容冲突", "建议补充", "归档"];
  const visible = activeRows
    .filter(({ f }) => !filter || f.group === filter)
    .sort((a, b) => {
      const priority = (row: typeof a) =>
        showAll && row.f.automatic === "已补入"
          ? -1
          : categories.indexOf(row.kind);
      return priority(a) - priority(b);
    });
  const scores = data.technicalScores?.result;
  const current = scores?.scopeVersion === scope ? scores : undefined;
  return (
    <section className="mb-4 space-y-2 rounded-lg border border-line bg-surface p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">AI 检查报告</h3>
        {report && (
          <div className="flex flex-wrap gap-3 text-xs text-fg-muted">
            {categories.map((category) => {
              const count = rows.filter((row) => row.kind === category).length;
              return (
                <span
                  key={category}
                  className={
                    count && category === "风险与疑点"
                      ? "font-semibold text-failed-fg"
                      : count && category === "内容冲突"
                        ? "font-semibold text-stale-fg"
                        : undefined
                  }
                >
                  {category} {count}
                </span>
              );
            })}
          </div>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {additions.length > 0 && (
            <Button
              size="sm"
              onClick={() => {
                setShowAll(true);
                setFilter("");
                setOpen(true);
              }}
            >
              查看自动补入 {additions.length} 条
            </Button>
          )}
          {report && (
            <Button size="sm" onClick={() => setOpen(!open)}>
              {open ? "收起报告" : "展开报告"}
            </Button>
          )}
          {config && hasPending && !running && (
            <Button size="sm" disabled={disabled} onClick={() => run()}>
              仅本地解析
            </Button>
          )}
          {running ? (
            <Button
              size="sm"
              onClick={() => void window.projects.cancelTenderAgent(id, scope)}
            >
              停止智能解析
            </Button>
          ) : (
            (config || hasPending) && (
              <Button
                size="sm"
                icon={Sparkles}
                variant="primary"
                disabled={disabled}
                onClick={() => run(config?.revision)}
              >
                {action.isPending
                  ? "处理中…"
                  : !config
                    ? "开始本地解析"
                    : report
                      ? "重新智能解析"
                      : "开始智能解析"}
              </Button>
            )
          )}
        </div>
      </div>
      <p className="text-xs text-fg-muted">
        {config ? (
          <>
            智能解析会将锁定范围的正文和表格发送至 {config.model.model}（
            {config.model.baseUrl}
            ），跳过检测到的敏感行。
          </>
        ) : (
          "当前使用本地解析，可在设置中配置文本模型补查风险和遗漏。"
        )}
      </p>
      {running && <p role="status">{running}</p>}
      {(action.error || state.error) && (
        <p role="alert" className="text-failed-fg">
          {(action.error ?? state.error)?.message.replace(
            /^Error invoking remote method '[^']+': (?:Error: )?/u,
            "",
          )}
        </p>
      )}
      {report && open && (
        <>
          <details className="text-xs text-fg-muted">
            <summary className="cursor-pointer">解析详情</summary>{" "}
            {config &&
              tenderTimeoutMs(config.model) > config.model.timeoutMs && (
                <p className="text-xs text-fg-muted">
                  长文解析单次超时自动延长至{" "}
                  {tenderTimeoutMs(config.model) / 1000} 秒，其他任务沿用设置。
                </p>
              )}
            <p>
              {report.model} · {new Date(report.createdAt).toLocaleString()} ·{" "}
              {report.segments} 段 · {report.calls} 次调用 · 续用{" "}
              {report.reused} 次结果 · 跳过 {report.excluded} 行 · 未通过校验{" "}
              {report.rejected} 条。引用已匹配原文，判断和遗漏请人工核对。
            </p>
          </details>{" "}
          {report.warnings.map((w) => (
            <p key={w} className="text-stale-fg">
              {w}
            </p>
          ))}
          {current?.items.length ? (
            <p>
              当前技术评分 {current.items.length} 项，共{" "}
              {Number(
                current.items
                  .reduce((sum, item) => sum + item.points, 0)
                  .toFixed(4),
              )}{" "}
              分。
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="筛选报告类别"
              className="rounded-md border border-line bg-surface p-1"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">全部类别</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g} · {activeRows.filter(({ f }) => f.group === g).length}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={showAll}
                onChange={(e) => {
                  setShowAll(e.target.checked);
                  setFilter("");
                }}
              />
              显示全部（含普通条款和已处理项）
            </label>
          </div>
          <div className="max-h-96 divide-y divide-line overflow-auto">
            {!visible.length && (
              <p className="py-3">
                {filter || showAll
                  ? "当前筛选下没有相关条款。"
                  : "暂无需要关注的条款，可勾选显示全部查看归档。"}
              </p>
            )}
            {visible.map(
              ({
                f,
                index,
                score,
                included,
                nameConflict,
                manual,
                target,
                kind,
                risk,
                fieldConflict,
                canAdopt,
              }) => {
                const mapping =
                  score &&
                  mappings.data?.items.find(
                    (item) => item.scoreId === score.id,
                  );
                const decision = mapping?.decision;
                const chapter =
                  decision?.kind === "chapter"
                    ? mappings.data?.chapters.find(
                        (c) => c.id === decision.chapterId,
                      )
                    : undefined;
                return (
                  <article key={index} className="space-y-1 py-3 break-words">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong
                        className={risk ? "text-failed-fg" : "text-accent-text"}
                      >
                        {f.group}
                      </strong>
                      <strong>
                        {f.label} {f.points && f.points + " 分"}
                      </strong>
                      <span className="ml-auto text-xs">
                        {f.automatic ??
                          (f.status === "待核对"
                            ? kind === "归档"
                              ? "仅供参考"
                              : kind
                            : f.status === "不适用"
                              ? "已忽略"
                              : f.status === "已核对" && risk
                                ? "已读"
                                : f.status)}
                      </span>
                    </div>
                    <blockquote className="border-l-2 border-line pl-2 text-fg-muted">
                      {f.quote}
                    </blockquote>
                    <SourceRef
                      target={{
                        fileId: f.fileId,
                        ordinal: f.ordinal,
                        generation: f.generation,
                        row: f.row,
                        label: f.location,
                      }}
                    />
                    <p>AI 建议 · {f.action}</p>
                    {included && (
                      <p className="text-fg-muted">当前解析已包含这条原文。</p>
                    )}
                    {fieldConflict && kind === "内容冲突" && (
                      <p className="text-stale-fg">
                        同一字段有不同表述，请对照原文。
                      </p>
                    )}
                    {nameConflict && (
                      <p className="text-stale-fg">
                        已有同名评分项，请核对两处出处和分值。
                      </p>
                    )}
                    {manual && f.status === "待核对" && (
                      <p className="text-stale-fg">
                        该项有人工结论，请在对应结果中核对。
                      </p>
                    )}
                    {score &&
                      f.status === "待核对" &&
                      (score.points !== f.points ||
                        score.name !== f.label ||
                        score.criterion !== f.quote) && (
                        <p className="text-stale-fg">
                          同一评分行与当前结果不一致，请对照原表核对名称、分值和标准。
                        </p>
                      )}
                    {score && (
                      <p>
                        已提取 {score.points} 分 ·{" "}
                        {mapping?.status === "mapped"
                          ? chapter?.title
                          : decision?.kind === "not_applicable"
                            ? "目录标记不适用"
                            : "待映射章节"}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {findingGroups[f.group] && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            document
                              .getElementById(
                                "analysis-" + findingGroups[f.group],
                              )
                              ?.scrollIntoView()
                          }
                        >
                          查看对应结果
                        </Button>
                      )}
                      {f.automatic === "已补入" ? (
                        <Button
                          size="sm"
                          disabled={disabled}
                          onClick={() => review(index, "撤销补入")}
                        >
                          撤销补入
                        </Button>
                      ) : kind === "风险与疑点" ? (
                        <Button
                          size="sm"
                          disabled={disabled}
                          onClick={() => review(index, "已核对")}
                        >
                          标记已读
                        </Button>
                      ) : kind === "内容冲突" || kind === "建议补充" ? (
                        <>
                          {canAdopt ? (
                            <Button
                              size="sm"
                              disabled={disabled}
                              onClick={() => review(index, "已采纳")}
                            >
                              采纳并追加原文
                            </Button>
                          ) : target && !manual ? (
                            editor(target)
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={disabled}
                            onClick={() => review(index, "不适用")}
                          >
                            忽略
                          </Button>
                        </>
                      ) : !f.automatic &&
                        (risk || target) &&
                        (f.status === "已核对" || f.status === "不适用") ? (
                        <Button
                          size="sm"
                          disabled={disabled}
                          onClick={() => review(index, "待核对")}
                        >
                          恢复提醒
                        </Button>
                      ) : null}
                    </div>
                  </article>
                );
              },
            )}
          </div>
        </>
      )}
    </section>
  );
}
