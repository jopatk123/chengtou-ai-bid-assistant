import { reportChecks, isMissing } from "./report-checks";
import { TenderPanel } from "./TenderPanel";
import { queryClient } from "../../../../queries/projects";
import {
  technicalAnalysisKeys,
  editableFieldKeys,
  scoreEditFields,
  nextStepForMode,
  resolveStepForMode,
  STEP_LABELS,
  type AnalysisConfirmation,
  type ManualConclusion,
  type TechnicalAnalysisKey,
  type StepStatus,
  type WorkMode,
} from "@chengtou/contracts";
import { CheckCircle2, Play, ScanSearch } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";

import type {
  AnalysisItem,
  WorkbenchSnapshot,
} from "../../../../queries/viewModels";
import { useNavigation } from "../../../../stores/navigation";
import { useTenderState } from "./useTenderState";
import { useIsMutating } from "@tanstack/react-query";
import { runPending } from "./runPending";
import { AnalysisFieldEditor } from "./AnalysisFieldEditor";
import { ManualConclusionForm } from "./ManualConclusionForm";
import { AnalysisDetail } from "./AnalysisDetail";
import { Metric, StepFrame } from "../StepFrame";

const settled = (item: AnalysisItem) =>
  item.state === "found" ||
  item.state === "not_mentioned" ||
  item.state === "not_applicable";

function confirmAnalysisActionLabel(mode: WorkMode): string {
  const next = nextStepForMode(mode, "analysis");
  return next ? `确认并进入${STEP_LABELS[next]}` : "确认解析结果";
}

export function AnalysisStep({
  data,
  status,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
}) {
  const items = data.analysis;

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
  const isStale = (item: AnalysisItem) => {
    const analysis = controls.get(item.key)?.state;
    return Boolean(
      analysis?.result &&
      analysis.lockedVersion !== analysis.result.scopeVersion,
    );
  };
  const [localBusy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scopeVersion = data.projectInfo?.lockedVersion;
  const tender = useTenderState(data.project.id, scopeVersion ?? null);
  const mutating = useIsMutating({ mutationKey: ["tender", data.project.id] });
  const busy = localBusy || !!mutating || !!tender.data?.progress;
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
          queryClient.invalidateQueries({
            queryKey: ["tender", data.project.id],
          }),
        ]);
      } finally {
        setBusy(false);
      }
    }
  }
  function run(key: string) {
    const control = controls.get(key);
    const info = control?.state;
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
        processed < pending.length
          ? `本地解析已停止，已处理 ${processed}/${pending.length} 项。`
          : "",
      );
    }, "批量执行中断，已保存的单项结果可在核对范围后继续使用。");
    if (!ok) setProgress("");
    batch.current = null;
    return ok && !controller.signal.aborted;
  }
  async function confirm() {
    if (!ready || !scopeVersion) return;
    const versions = Object.fromEntries(
      technicalAnalysisKeys.map((key) => [
        key,
        controls.get(key)?.state?.result?.version,
      ]),
    ) as AnalysisConfirmation["versions"];
    const ok = await execute(
      () =>
        window.projects.confirmAnalysis(data.project.id, {
          scopeVersion,
          versions,
        }),
      "确认未完成，请核对最新范围和六项解析结果后重试。",
    );
    const { route, navigate } = useNavigation.getState();
    const next = nextStepForMode(data.project.mode, "analysis");
    const staying =
      route.name === "workbench" &&
      route.projectId === data.project.id &&
      resolveStepForMode(
        data.project.mode,
        route.step,
        data.project.lastStep,
      ) === "analysis";
    if (ok && next && staying) navigate({ ...route, step: next });
  }
  const scores = data.technicalScores?.result;
  const fieldResults = {
    techRequirements: scores
      ? { ...scores, fields: scoreEditFields(scores) }
      : null,
    projectOverview: data.projectOverview?.result,
    responseFileRequirements: data.responseRequirements?.result,
    projectInfo: data.projectInfo?.result,
    partAInfo: data.purchaser?.result,
    deliveryAndServiceRequirements: data.delivery?.result,
  };
  const issues = items
    .filter((item) => isStale(item) || item.state === "failed")
    .map((item) => ({
      key: item.key,
      message:
        item.title +
        (isStale(item)
          ? " · 范围已变化"
          : isMissing(item.error)
            ? " · 未找到明确原文"
            : " · 解析失败"),
    }));
  if (scopeVersion)
    issues.push(
      ...reportChecks(data, scopeVersion, tender.data?.report?.findings ?? []),
    );
  function editor(selectedKey: string) {
    const selected = items.find((item) => item.key === selectedKey);
    if (!selected || isStale(selected)) return;
    const fieldKey = editableFieldKeys.find((key) => key === selectedKey);
    const fieldResult = fieldKey && fieldResults[fieldKey];
    return fieldKey &&
      fieldResult &&
      ("fields" in fieldResult ? fieldResult.fields : fieldResult.clauses)
        .length ? (
      <AnalysisFieldEditor
        key={JSON.stringify([data.project.id, fieldKey, fieldResult.version])}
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
    ) : undefined;
  }
  function section(selected: AnalysisItem) {
    const selectedKey = selected.key;
    const control = controls.get(selectedKey);
    const info = control?.state;
    const stale = isStale(selected);
    return (
      <div
        key={selectedKey}
        id={"analysis-" + selectedKey}
        className="scroll-mt-3"
      >
        {stale && (
          <p className="text-sm text-stale-fg">
            范围已变化，请在更多操作中重新解析或核对人工结论。
          </p>
        )}
        <AnalysisDetail
          editor={
            info?.lockedVersion && !stale && isMissing(selected.error) ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  execute(
                    () =>
                      window.projects.saveManualConclusion(data.project.id, {
                        key: selectedKey as TechnicalAnalysisKey,
                        scopeVersion: info.lockedVersion!,
                        resultVersion: info.result!.version,
                        state: "not_mentioned",
                        reason: `已核对当前投标范围，未找到明确的${selected.title}。`,
                      }),
                    "保存未完成，请核对当前范围后重试。",
                  )
                }
              >
                确认未提及
              </Button>
            ) : (
              editor(selectedKey)
            )
          }
          execution={
            info && (
              <details className="mt-3 text-xs text-fg-muted">
                <summary className="cursor-pointer">更多操作</summary>
                <p className="my-2">
                  {control?.description}
                  {info.result &&
                    `结果 V${info.result.version} · 投标范围 V${info.result.scopeVersion}`}
                </p>
                <div className="flex flex-wrap items-start gap-2">
                  {" "}
                  <Button
                    size="sm"
                    icon={Play}
                    onClick={() => run(selectedKey)}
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
                            window.projects.saveManualConclusion(
                              data.project.id,
                              {
                                key: selectedKey as TechnicalAnalysisKey,
                                scopeVersion: info.lockedVersion!,
                                resultVersion: info.result?.version ?? 0,
                                ...value,
                              },
                            ),
                          "保存未完成，请核对当前范围和结果版本后重试。",
                        )
                      }
                    />
                  )}
                </div>
              </details>
            )
          }
          item={selected}
          scoreItems={data.scoreItems}
          outline={data.outline}
        />
      </div>
    );
  }
  return (
    <StepFrame
      step="analysis"
      status={status}
      description="核对评分、风险和项目要求，点击出处可对照原文。"
      summary={
        <Metric
          label="技术评分"
          value={
            scores && scores.scopeVersion === scopeVersion
              ? scores.items.length
              : 0
          }
        />
      }
      actions={
        <>
          {batch.current && busy && (
            <Button onClick={() => batch.current?.abort()}>停止批量执行</Button>
          )}
          <Button
            variant="primary"
            icon={CheckCircle2}
            onClick={confirm}
            disabled={busy || status === "completed"}
            unavailable={
              !scopeVersion
                ? "请先锁定投标范围"
                : !ready
                  ? "请先完成解析并处理待复核项"
                  : undefined
            }
          >
            {status === "completed"
              ? "解析结果已确认"
              : confirmAnalysisActionLabel(data.project.mode)}
          </Button>
        </>
      }
    >
      {!scopeVersion && !items.length ? (
        <EmptyState
          icon={ScanSearch}
          title="尚未执行招标解析"
          description="请先确认投标范围。"
          className="h-full"
        />
      ) : (
        <div id="analysis-report" className="space-y-4 p-4">
          {progress && (
            <p role="status" className="text-sm">
              {progress}
            </p>
          )}
          {error && (
            <p role="alert" className="text-failed-fg">
              {error}
            </p>
          )}
          {issues.length > 0 && (
            <nav
              aria-label="需要核对"
              className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-3 text-sm text-stale-fg"
            >
              请核对以下内容
              {issues.map((item, index) => (
                <Button
                  size="sm"
                  key={item.key + index}
                  className="h-auto min-h-7 max-w-full py-1 text-left whitespace-normal break-words"
                  onClick={() =>
                    document
                      .getElementById("analysis-" + item.key)
                      ?.scrollIntoView()
                  }
                >
                  {item.message}
                </Button>
              ))}
            </nav>
          )}
          {scopeVersion && (
            <TenderPanel
              editor={editor}
              key={data.project.id + ":" + scopeVersion}
              data={data}
              state={tender}
              busy={localBusy}
              scope={scopeVersion}
              prepare={runAll}
              hasPending={!!pending.length}
              version={(key) => controls.get(key)?.state?.result?.version ?? 0}
            />
          )}
          {items.map(section)}
        </div>
      )}
    </StepFrame>
  );
}
