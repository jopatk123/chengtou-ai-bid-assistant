import type { StepKey, StepStatus } from "@chengtou/contracts";
import { FileOutput, ScanLine } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../../components/Button";
import { EmptyState } from "../../../../components/EmptyState";
import { Section } from "../../../../components/Panel";
import { Segmented } from "../../../../components/Tabs";
import {
  useExportState,
  type ExportKind,
  type TocRoute,
} from "../../../../queries/export";
import type { WorkbenchSnapshot } from "../../../../queries/viewModels";
import { notYet } from "../../../shared/labels";
import { Metric, StepFrame } from "../StepFrame";
import { LocalDraftExportStep } from "./LocalDraftExportStep";
import { ExportHistory } from "./ExportHistory";
import { groupByOutcome } from "./precheck";
import { PrecheckReport } from "./PrecheckReport";

const KIND_HINT: Record<ExportKind, string> = {
  draft: "缺项保留可定位的占位，并随导出件附问题清单。",
  final: "待填写、待复核、缺图和未核实的补全值都须先处理。",
};

const ROUTE_HINT: Record<TocRoute, string> = {
  field_update: "生成目录与页码域，需在 WPS 中更新域并核对页数。",
  backfill: "导出时回填页码，按验证过的字体与分页环境计算。",
};

export function ExportStep({
  data,
  status,
  onLocate,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
  onLocate: (step: StepKey, nodeId?: string) => void;
}) {
  return data.technicalScores ? (
    <LocalDraftExportStep
      projectId={data.project.id}
      status={status}
      scope={data.technicalScores.lockedVersion}
      onLocate={onLocate}
      full={data.project.mode === "full"}
    />
  ) : (
    <DemoExportStep data={data} status={status} onLocate={onLocate} />
  );
}

function DemoExportStep({
  data,
  status,
  onLocate,
}: {
  data: WorkbenchSnapshot;
  status: StepStatus;
  onLocate: (step: StepKey, nodeId?: string) => void;
}) {
  const projectId = data.project.id;
  const { data: state } = useExportState(projectId);
  const [kind, setKind] = useState<ExportKind>("draft");
  const groups = state?.precheck
    ? groupByOutcome(state.precheck.issues, kind)
    : undefined;
  const blocked = groups ? groups.block.length : 0;

  return (
    <StepFrame
      step="export"
      status={status}
      description="冻结快照后预检，再按样式模板导出可编辑的 Word；同一快照重复导出结果一致。"
      summary={
        groups && (
          <>
            <Metric
              label="阻止"
              value={groups.block.length}
              tone={groups.block.length ? "danger" : undefined}
            />
            <Metric
              label="保留占位"
              value={groups.keep.length}
              tone={groups.keep.length ? "attention" : undefined}
            />
            <Metric label="导出记录" value={state?.records.length ?? 0} />
          </>
        )
      }
      actions={
        <>
          <Button icon={ScanLine} unavailable={notYet()}>
            重新预检
          </Button>
          <Button
            variant="primary"
            icon={FileOutput}
            unavailable={
              blocked
                ? `有 ${blocked} 项阻止${kind === "draft" ? "草稿" : "定稿"}导出`
                : notYet()
            }
          >
            导出{kind === "draft" ? "草稿" : "定稿"}
          </Button>
        </>
      }
    >
      {!state ? (
        <EmptyState
          icon={FileOutput}
          title="尚无可导出的内容"
          description="写作完成后，在这里冻结快照、预检并导出 Word。"
          className="h-full"
        />
      ) : (
        <div className="mx-auto max-w-5xl space-y-4 p-5">
          <Section title="导出设置" flush>
            <dl className="grid grid-cols-[6rem_1fr] items-center gap-x-4 gap-y-3 px-4 py-3 text-sm">
              <dt className="text-fg-subtle">导出类型</dt>
              <dd className="flex flex-wrap items-center gap-3">
                <Segmented
                  label="导出类型"
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: "draft", label: "草稿" },
                    { value: "final", label: "定稿" },
                  ]}
                />
                <span className="text-xs text-fg-subtle">
                  {KIND_HINT[kind]}
                </span>
              </dd>
              <dt className="text-fg-subtle">样式模板</dt>
              <dd className="flex items-center gap-3 text-fg">
                {state.styleTemplate}
                <Button size="sm" unavailable={notYet()}>
                  更换
                </Button>
              </dd>
              <dt className="text-fg-subtle">目录与页码</dt>
              <dd className="text-xs text-fg-muted">
                {ROUTE_HINT[state.tocRoute]}
              </dd>
            </dl>
          </Section>
          {state.precheck && (
            <PrecheckReport
              precheck={state.precheck}
              kind={kind}
              onLocate={onLocate}
            />
          )}
          <ExportHistory records={state.records} />
        </div>
      )}
    </StepFrame>
  );
}
