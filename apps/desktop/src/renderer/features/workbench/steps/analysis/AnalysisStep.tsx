import { TenderPanel } from "./TenderPanel";
import { queryClient } from "../../../../queries/projects";
import {
  technicalAnalysisKeys,
  editableFieldKeys,
  scoreEditFields,
  type AnalysisConfirmation,
  type ManualConclusion,
  type TechnicalAnalysisKey,
  type StepStatus,
} from "@chengtou/contracts";
import { CheckCircle2, Play, ScanSearch } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { StatusDot } from "../../../../components/Badge";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { cn } from "../../../../lib/cn";
import type {
  AnalysisGroup,
  AnalysisItem,
  WorkbenchSnapshot,
} from "../../../../queries/viewModels";
import {
  ANALYSIS_GROUP_LABEL,
  ANALYSIS_STATE_META,
  NOT_AVAILABLE,
} from "../../../shared/labels";
import { runPending } from "./runPending";
import { AnalysisFieldEditor } from "./AnalysisFieldEditor";
import { ManualConclusionForm } from "./ManualConclusionForm";
import { AnalysisDetail } from "./AnalysisDetail";
import { Metric, StepFrame } from "../StepFrame";

const GROUPS = Object.keys(ANALYSIS_GROUP_LABEL) as AnalysisGroup[];

const settled = (item: AnalysisItem) =>
  item.state === "found" ||
  item.state === "not_mentioned" ||
  item.state === "not_applicable";

export function AnalysisStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  const items = data.analysis;
  const [selectedKey, setSelectedKey] = useState(items[0]?.key);
  const controls = new Map<
    string,
    {
      state?: {
        lockedVersion: number | null;
        result: {
          version: number;
          scopeVersion: number;
          manual?: ManualConclusion;
          userEdited?: boolean;
        } | null;
      };
      method:
        | "runProjectInfo"
        | "runTechnicalScores"
        | "runDelivery"
        | "runProjectOverview"
        | "runResponseRequirements"
        | "runPurchaser";
      description: string;
      button: string;
    }
  >([
    [
      "projectInfo",
      {
        state: data.projectInfo,
        method: "runProjectInfo",
        description: "本地按原文明示字段提取项目信息。",
        button: "执行项目信息解析",
      },
    ],
    [
      "techRequirements",
      {
        state: data.technicalScores,
        method: "runTechnicalScores",
        description: "本地按技术评分表逐行提取，出处保留表格行号。",
        button: "执行技术评分解析",
      },
    ],
    [
      "projectOverview",
      {
        state: data.projectOverview,
        method: "runProjectOverview",
        description: "从已锁定标段的概述或概况中摘录原文，每段保留出处。",
        button: "执行项目概述解析",
      },
    ],
    [
      "responseFileRequirements",
      {
        state: data.responseRequirements,
        method: "runResponseRequirements",
        description: "逐条提取原文明示的响应文件要求，并保留出处。",
        button: "执行响应文件要求解析",
      },
    ],
    [
      "partAInfo",
      {
        state: data.purchaser,
        method: "runPurchaser",
        description: "按原文角色归属提取采购人名称、联系人和电话。",
        button: "执行甲方信息解析",
      },
    ],
    [
      "deliveryAndServiceRequirements",
      {
        state: data.delivery,
        method: "runDelivery",
        description: "提取正文和表格中明确标注的服务期限、交货期限及交付要求。",
        button: "执行交货和服务要求解析",
      },
    ],
  ]);
  const control = controls.get(selectedKey);
  const info = control?.state;
  const isStale = (item: AnalysisItem) => {
    const analysis = controls.get(item.key)?.state;
    return Boolean(
      analysis?.result &&
      analysis.lockedVersion !== analysis.result.scopeVersion,
    );
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stale = Boolean(
    info?.result && info.lockedVersion !== info.result.scopeVersion,
  );
  const scopeVersion = data.projectInfo?.lockedVersion;
  const batch = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState("");
  useEffect(() => () => batch.current?.abort(), [data.project.id]);
  const pending = technicalAnalysisKeys.filter((key) => {
    const result = controls.get(key)?.state?.result;
    return (
      !result?.manual &&
      !result?.userEdited &&
      (!result ||
        result.scopeVersion !== scopeVersion ||
        items.some((item) => item.key === key && item.state === "failed"))
    );
  });
  const ready = Boolean(
    scopeVersion &&
    technicalAnalysisKeys.every((key) => {
      const result = controls.get(key)?.state?.result;
      return (
        result?.scopeVersion === scopeVersion &&
        items.some((item) => item.key === key && settled(item))
      );
    }),
  );
  async function execute(action: () => Promise<void>, message: string) {
    setBusy(true);
    setError("");
    try {
      await action();
      return true;
    } catch {
      setError(message);
      return false;
    } finally {
      try {
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ["workbench", data.project.id],
          }),
          queryClient.invalidateQueries({ queryKey: ["projects"] }),
        ]);
      } finally {
        setBusy(false);
      }
    }
  }
  function run() {
    if (!control || !info?.lockedVersion) return;
    const manualResult =
      info.result?.manual || info.result?.userEdited ? info.result : null;
    if (
      manualResult &&
      !window.confirm("重新解析将替换当前人工修改或人工结论，是否继续？")
    )
      return;
    const version = manualResult
      ? {
          scopeVersion: info.lockedVersion,
          replaceVersion: manualResult.version,
        }
      : info.lockedVersion;
    return execute(
      () => window.projects[control.method](data.project.id, version),
      "执行未完成，请核对当前锁定范围后重试。",
    );
  }
  async function runAll() {
    if (!scopeVersion || busy || batch.current) return false;
    if (!pending.length) return true;
    const controller = new AbortController();
    batch.current = controller;
    const ok = await execute(async () => {
      const processed = await runPending(
        pending,
        controller.signal,
        async (key, index) => {
          setProgress(
            `正在处理 ${index + 1}/${pending.length} · ${items.find((item) => item.key === key)?.title}`,
          );
          await window.projects[controls.get(key)!.method](data.project.id, {
            scopeVersion,
            pendingOnly: true,
          });
        },
      );
      setProgress(
        `${processed < pending.length ? "批量执行已停止" : "批量执行结束"}，已处理 ${processed}/${pending.length} 项。`,
      );
    }, "批量执行中断，已保存的单项结果可在核对范围后继续使用。");
    if (!ok) setProgress("");
    batch.current = null;
    return ok && !controller.signal.aborted;
  }
  function confirm() {
    if (!ready || !scopeVersion) return;
    const versions = Object.fromEntries(
      technicalAnalysisKeys.map((key) => [
        key,
        controls.get(key)?.state?.result?.version,
      ]),
    ) as AnalysisConfirmation["versions"];
    return execute(
      () =>
        window.projects.confirmAnalysis(data.project.id, {
          scopeVersion,
          versions,
        }),
      "确认未完成，请核对最新范围和六项解析结果后重试。",
    );
  }
  const selected = items.find((item) => item.key === selectedKey);
  const scores = data.technicalScores?.result;
  const fieldResults = {
    techRequirements:
      selectedKey === "techRequirements" && scores
        ? { ...scores, fields: scoreEditFields(scores) }
        : null,
    projectOverview: data.projectOverview?.result,
    responseFileRequirements: data.responseRequirements?.result,
    projectInfo: data.projectInfo?.result,
    partAInfo: data.purchaser?.result,
    deliveryAndServiceRequirements: data.delivery?.result,
  };
  const fieldKey = editableFieldKeys.find((key) => key === selectedKey);
  const fieldResult = fieldKey && fieldResults[fieldKey];
  const required = items.filter((item) => item.required);
  const optional = items.filter((item) => !item.required);
  const failed = items.filter((item) => item.state === "failed").length;

  return (
    <StepFrame
      step="analysis"
      status={status}
      description="本地提取六项必选内容，智能解析可补查评分、风险和响应要求。核对后确认。"
      summary={
        <>
          <Metric
            label="必选项"
            value={`${required.filter((item) => settled(item) && !isStale(item)).length}/${info ? 6 : required.length}`}
          />
          <Metric
            label="可选项"
            value={`${optional.filter(settled).length}/${optional.length}`}
          />
          <Metric
            label="执行失败"
            value={failed}
            tone={failed ? "danger" : undefined}
          />
        </>
      }
      actions={
        <>
          <Button
            icon={Play}
            onClick={runAll}
            disabled={busy}
            unavailable={
              !data.projectInfo
                ? NOT_AVAILABLE
                : !scopeVersion
                  ? "请先锁定投标范围"
                  : !pending.length
                    ? "当前没有待批量执行的项目；人工结论请逐项核对"
                    : undefined
            }
          >
            全部执行
          </Button>
          {batch.current && busy && (
            <Button onClick={() => batch.current?.abort()}>停止批量执行</Button>
          )}
          <Button
            variant="primary"
            icon={CheckCircle2}
            onClick={confirm}
            disabled={busy || status === "completed"}
            unavailable={
              !data.projectInfo
                ? NOT_AVAILABLE
                : !scopeVersion
                  ? "请先锁定投标范围"
                  : !ready
                    ? "请先完成当前范围的六项必选解析，处理失败或待复核的结果"
                    : undefined
            }
          >
            {status === "completed" ? "解析结果已确认" : "确认解析结果"}
          </Button>
        </>
      }
    >
      {items.length === 0 ? (
        <EmptyState
          icon={ScanSearch}
          title="尚未执行招标解析"
          description="请先确认投标范围。"
          className="h-full"
        />
      ) : (
        <div className="flex h-full min-h-0">
          <nav
            aria-label="解析项"
            className="w-56 shrink-0 overflow-auto border-r border-line bg-surface py-2"
          >
            {GROUPS.filter((group) =>
              items.some((item) => item.group === group),
            ).map((group) => (
              <div key={group} className="mb-2">
                <h3 className="px-4 pt-1 pb-1 text-2xs font-semibold tracking-wider text-fg-subtle">
                  {ANALYSIS_GROUP_LABEL[group]}
                </h3>
                {items
                  .filter((item) => item.group === group)
                  .map((item) => {
                    const meta = ANALYSIS_STATE_META[item.state];
                    const active = item.key === selectedKey;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setSelectedKey(item.key)}
                        className={cn(
                          "relative flex h-8 w-full items-center gap-2 px-4 text-left text-sm",
                          active
                            ? "bg-accent-soft font-medium text-accent-text"
                            : "text-fg hover:bg-subtle",
                        )}
                      >
                        {active && (
                          <span className="absolute inset-y-0 left-0 w-0.5 bg-accent" />
                        )}
                        <StatusDot tone={meta.tone} />
                        <span className="min-w-0 flex-1 truncate">
                          {item.title}
                        </span>
                        {item.required && (
                          <span className="rounded-xs bg-accent-soft px-1 text-2xs font-medium text-accent-text">
                            必选
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            ))}
          </nav>
          <div className="min-w-0 flex-1 overflow-auto p-5">
            {scopeVersion && (
              <TenderPanel
                key={data.project.id + ":" + scopeVersion}
                data={data}
                busy={busy}
                scope={scopeVersion}
                prepare={runAll}
                version={(key) =>
                  controls.get(key)?.state?.result?.version ?? 0
                }
              />
            )}
            {info && (
              <p className="mb-3 text-sm text-fg-muted">
                {control?.description}
                {info.result &&
                  `结果 V${info.result.version} · 投标范围 V${info.result.scopeVersion}`}
                {stale && " · 待复核，请按当前锁定范围重新执行。"}
              </p>
            )}
            {progress && (
              <p role="status" className="mb-3 text-sm">
                {progress}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            {info?.lockedVersion && (
              <ManualConclusionForm
                key={JSON.stringify([
                  data.project.id,
                  selectedKey,
                  info.lockedVersion,
                  info.result?.version,
                ])}
                initial={stale ? undefined : info.result?.manual}
                busy={busy}
                save={(value) =>
                  execute(
                    () =>
                      window.projects.saveManualConclusion(data.project.id, {
                        key: selectedKey as TechnicalAnalysisKey,
                        scopeVersion: info.lockedVersion!,
                        resultVersion: info.result?.version ?? 0,
                        ...value,
                      }),
                    "保存未完成，请核对当前范围和结果版本后重试。",
                  )
                }
              />
            )}
            {selected && (
              <AnalysisDetail
                editor={
                  fieldKey &&
                  !stale &&
                  fieldResult &&
                  ("fields" in fieldResult
                    ? fieldResult.fields
                    : fieldResult.clauses
                  ).length ? (
                    <AnalysisFieldEditor
                      key={JSON.stringify([
                        data.project.id,
                        fieldKey,
                        fieldResult.version,
                      ])}
                      title={selected.title}
                      result={fieldResult}
                      busy={busy}
                      save={(edit) =>
                        execute(
                          () =>
                            window.projects.editAnalysisFields(
                              data.project.id,
                              fieldKey,
                              edit,
                            ),
                          "保存未完成，请核对当前范围和结果版本后重试。",
                        )
                      }
                    />
                  ) : undefined
                }
                execution={
                  info && (
                    <Button
                      size="sm"
                      icon={Play}
                      onClick={run}
                      disabled={busy}
                      unavailable={
                        !info.lockedVersion ? "请先锁定投标范围" : undefined
                      }
                    >
                      {busy && !batch.current
                        ? "正在解析…"
                        : info.result
                          ? "重新解析"
                          : control?.button}
                    </Button>
                  )
                }
                item={selected}
                scoreItems={data.scoreItems}
                outline={data.outline}
              />
            )}
          </div>
        </div>
      )}
    </StepFrame>
  );
}
